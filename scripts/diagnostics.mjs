import { spawn, execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { request } from "node:http";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";

const defaultRoot = fileURLToPath(new URL("../", import.meta.url));
const execFileAsync = promisify(execFile);
const routes = ["/create/", "/extract/", "/text-vault/", "/settings/"];

async function metadata(filename) {
  try {
    return await stat(filename);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw error;
  }
}

export async function describeCache(projectRoot, mode = "build") {
  const relative = mode === "dev" ? ".next/dev/cache/turbopack" : ".next/cache/turbopack";
  const info = await metadata(path.join(projectRoot, relative));
  return {
    directory: relative,
    state: info?.isDirectory() ? "cache-directory-present" : "cache-directory-absent",
    modifiedAt: info?.mtime.toISOString() ?? null,
    caveat: "Cache presence does not prove a cache hit. OS/dependency cache warmth is unknown. Nothing is cleared.",
  };
}

async function packageVersion(projectRoot, name) {
  try {
    return JSON.parse(await readFile(path.join(projectRoot, "node_modules", name, "package.json"), "utf8")).version;
  } catch {
    return "not installed";
  }
}

async function windowsStorage(projectRoot) {
  const drive = /^([a-z]):/i.exec(projectRoot)?.[1];
  if (process.platform !== "win32" || !drive) return null;
  // Read-only device mapping. Do not change security, storage, or running processes.
  const command = `$disk = Get-Partition -DriveLetter '${drive}' | Get-Disk\n` +
    `$volume = Get-Volume -DriveLetter '${drive}'\n` +
    `[pscustomobject]@{ Drive = '${drive}'; Device = $disk.FriendlyName; Bus = [string]$disk.BusType; FreeBytes = $volume.SizeRemaining } | ConvertTo-Json -Compress`;
  try {
    const { stdout } = await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], {
      windowsHide: true, timeout: 8_000, maxBuffer: 64 * 1024,
    });
    return JSON.parse(stdout.trim());
  } catch {
    return { note: "Storage mapping unavailable; no disk type was inferred." };
  }
}

export async function collectDiagnostics(projectRoot = defaultRoot) {
  const [next, typescript, react, buildCache, devCache, storage] = await Promise.all([
    packageVersion(projectRoot, "next"), packageVersion(projectRoot, "typescript"),
    packageVersion(projectRoot, "react"), describeCache(projectRoot),
    describeCache(projectRoot, "dev"), windowsStorage(projectRoot),
  ]);
  return {
    recordedAt: new Date().toISOString(), projectRoot,
    node: process.version, next, typescript, react,
    platform: `${process.platform} ${os.release()} ${process.arch}`,
    cpu: os.cpus()[0]?.model ?? "unknown", logicalCpus: os.cpus().length,
    totalMemoryMiB: Math.round(os.totalmem() / 1024 ** 2),
    freeMemoryMiB: Math.round(os.freemem() / 1024 ** 2),
    storage, buildCache, devCache,
    conditions: "Other processes and OS caches are not controlled. No caches are deleted, workspace moved, or security settings changed.",
  };
}

export function validateLocalUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Use a loopback HTTP origin only, for example http://127.0.0.1:3000.");
  }
  return url;
}

export function parseDiagnosticsArgs(args) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: {
      runs: { type: "string" }, url: { type: "string" }, label: { type: "string" },
      "dry-run": { type: "boolean" }, help: { type: "boolean", short: "h" },
    },
  });
  const command = positionals[0] ?? "environment";
  if (positionals.length > 1 || !["environment", "build", "http"].includes(command)) {
    throw new Error("Choose environment, build, or http. No cache-clearing/cold-run command is provided.");
  }
  const runs = values.runs ?? (command === "http" ? "3" : "1");
  const maximum = command === "http" ? 10 : 5;
  if (!/^\d+$/.test(runs) || Number(runs) < 1 || Number(runs) > maximum) {
    throw new Error(`Runs must be a number from 1 to ${maximum}.`);
  }
  return {
    command, runs: Number(runs), url: validateLocalUrl(values.url ?? "http://127.0.0.1:3000"),
    label: values.label ?? "unlabeled", dryRun: values["dry-run"] ?? false, help: values.help ?? false,
  };
}

async function runNextBuild(projectRoot) {
  const child = spawn(process.execPath, [path.join(projectRoot, "node_modules/next/dist/bin/next"), "build"], {
    cwd: projectRoot, stdio: ["inherit", "pipe", "pipe"], windowsHide: true,
  });
  child.stdout.pipe(process.stdout, { end: false });
  child.stderr.pipe(process.stderr, { end: false });
  return await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (exitCode, signal) => resolve({ exitCode: exitCode ?? 1, signal }));
  });
}

async function readFreshBuildTrace(projectRoot, startedAt) {
  const filename = path.join(projectRoot, ".next/trace");
  const info = await metadata(filename);
  if (!info || info.mtimeMs < startedAt || info.size > 10 * 1024 * 1024) return null;
  try {
    const names = new Set(["next-build", "run-turbopack", "run-typescript", "static-check", "static-generation"]);
    return (await readFile(filename, "utf8")).trim().split(/\r?\n/).flatMap(JSON.parse)
      .filter((span) => names.has(span.name))
      .map((span) => ({ name: span.name, seconds: Number((span.duration / 1_000_000).toFixed(3)) }));
  } catch {
    return null;
  }
}

export async function measureBuildRuns(
  { projectRoot = defaultRoot, runs = 1, label = "unlabeled", dryRun = false, onResult = () => {} } = {},
  execute = runNextBuild,
) {
  if (!Number.isInteger(runs) || runs < 1 || runs > 5) throw new Error("Build runs must be from 1 to 5.");
  const cli = path.join(projectRoot, "node_modules/next/dist/bin/next");
  if (!(await metadata(cli))?.isFile()) throw new Error('Next.js is not installed. Run "npm ci" first.');
  const results = [];
  for (let index = 0; index < runs; index += 1) {
    const cacheBefore = await describeCache(projectRoot);
    if (!dryRun && await metadata(path.join(projectRoot, ".next/lock"))) {
      throw new Error("A Next build lock is present. Wait for the existing build; this script will not stop it or delete its lock.");
    }
    const startedAt = Date.now();
    const started = performance.now();
    const result = dryRun ? { exitCode: null, signal: null } : await execute(projectRoot);
    const report = {
      label, run: index + 1, dryRun, command: `node ${cli} build`, cacheBefore,
      runCondition: index === 0 ? "first observed run; prior use unknown" : "sequential repeat; caches preserved, hits not verified",
      wallSeconds: dryRun ? null : Number(((performance.now() - started) / 1000).toFixed(3)),
      exitCode: result.exitCode, signal: result.signal ?? null,
      trace: result.exitCode === 0 ? await readFreshBuildTrace(projectRoot, startedAt) : null,
      caveat: "Trace spans may overlap and exclude startup/exit overhead. This does not measure browser performance or full process-tree memory.",
    };
    results.push(report);
    onResult(report);
    if (!dryRun && result.exitCode !== 0) break;
  }
  return results;
}

export async function probeHttp(url) {
  const target = url instanceof URL ? url : new URL(url);
  validateLocalUrl(target.origin);
  if (target.username || target.password || target.hash) throw new Error("Use a local URL without credentials or a fragment.");
  const started = performance.now();
  return await new Promise((resolve, reject) => {
    const req = request(target, { method: "GET", agent: false, headers: { "Accept-Encoding": "identity" } }, (response) => {
      const responseHeadersMs = performance.now() - started;
      let bytes = 0;
      response.on("data", (chunk) => { bytes += chunk.length; });
      response.once("error", reject);
      response.once("end", () => resolve({
        status: response.statusCode, responseHeadersMs: Number(responseHeadersMs.toFixed(2)),
        totalMs: Number((performance.now() - started).toFixed(2)), bytes,
      }));
    });
    req.setTimeout(10_000, () => req.destroy(new Error("Local HTTP request timed out after 10 seconds.")));
    req.once("error", reject);
    req.end();
  });
}

async function main() {
  const options = parseDiagnosticsArgs(process.argv.slice(2));
  if (options.help) {
    console.log(`Usage:
  npm run diagnose
  npm run benchmark:build -- --runs 2 --label hdd-existing-cache
  npm run benchmark:http -- --url http://127.0.0.1:4173 --runs 3
  npm run benchmark:build -- --dry-run

Builds are sequential and preserve caches; no result is automatically labeled cold or warm.
HTTP checks use an already-running local server and fresh connections. They do not restart it.
Reports go to stdout; build mode updates normal .next/out artifacts only.`);
    return;
  }
  console.log(JSON.stringify(await collectDiagnostics(), null, 2));
  if (options.command === "build") {
    const results = await measureBuildRuns({ ...options, onResult: (result) => console.log("BUILD_RESULT", JSON.stringify(result)) });
    if (results.some((result) => result.exitCode !== null && result.exitCode !== 0)) process.exitCode = 1;
  } else if (options.command === "http") {
    console.log("Existing server session; route compilation/cache history unknown. Fresh TCP connection per request; headers/response time is not paint, hydration, or INP.");
    for (const route of routes) {
      for (let index = 0; index < options.runs; index += 1) {
        const url = new URL(route, options.url);
        const result = options.dryRun ? { dryRun: true } : await probeHttp(url);
        console.log("HTTP_RESULT", JSON.stringify({ label: options.label, route, request: index + 1, ...result }));
        if (result.status && result.status !== 200) process.exitCode = 1;
      }
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
