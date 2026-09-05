import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import test from "node:test";
import { describeCache, measureBuildRuns, parseDiagnosticsArgs, probeHttp, validateLocalUrl } from "../diagnostics.mjs";
import { closeServer, createFixture } from "./helpers.mjs";

test("diagnostic CLI is bounded, local-only, and does not offer cache clearing", () => {
  assert.equal(parseDiagnosticsArgs([]).command, "environment");
  assert.equal(parseDiagnosticsArgs(["http"]).runs, 3);
  assert.equal(parseDiagnosticsArgs(["build", "--runs", "2", "--dry-run"]).dryRun, true);
  for (const args of [["build", "--runs", "0"], ["build", "--runs", "6"], ["http", "--runs", "11"], ["build", "--cold"], ["clean"]]) {
    assert.throws(() => parseDiagnosticsArgs(args));
  }
  for (const url of ["https://example.com", "http://example.com", "http://localhost/path", "http://user:pass@localhost", "http://localhost/?token=secret"]) {
    assert.throws(() => validateLocalUrl(url));
  }
  assert.equal(validateLocalUrl("http://127.0.0.1:4173").port, "4173");
});

async function buildFixture(t) {
  const fixture = await createFixture();
  t.after(fixture.cleanup);
  const cli = path.join(fixture.directory, "node_modules/next/dist/bin/next");
  await mkdir(path.dirname(cli), { recursive: true });
  await writeFile(cli, "// Test marker; never executed as Next.js.");
  return fixture.directory;
}

test("cache reporting labels presence, not unverified cold/warm state", async (t) => {
  const root = await buildFixture(t);
  assert.equal((await describeCache(root)).state, "cache-directory-absent");
  const cache = path.join(root, ".next/cache/turbopack");
  await mkdir(cache, { recursive: true });
  await writeFile(path.join(cache, "keep.txt"), "KEEP");
  assert.equal((await describeCache(root)).state, "cache-directory-present");
  assert.equal(await readFile(path.join(cache, "keep.txt"), "utf8"), "KEEP");
});

test("dry-run never executes a build and preserves existing locks and caches", async (t) => {
  const root = await buildFixture(t);
  await mkdir(path.join(root, ".next/cache/turbopack"), { recursive: true });
  await writeFile(path.join(root, ".next/lock"), "EXISTING_LOCK");
  const results = await measureBuildRuns({ projectRoot: root, runs: 2, dryRun: true }, () => assert.fail("Build must not execute"));
  assert.equal(results.length, 2);
  assert.equal(results[0].wallSeconds, null);
  assert.equal(results[0].exitCode, null);
  assert.equal(await readFile(path.join(root, ".next/lock"), "utf8"), "EXISTING_LOCK");
});

test("repeated builds are sequential and preserve the cache produced by the first run", async (t) => {
  const root = await buildFixture(t);
  let active = 0;
  let calls = 0;
  const results = await measureBuildRuns({ projectRoot: root, runs: 2 }, async () => {
    assert.equal(active, 0);
    active += 1;
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    await mkdir(path.join(root, ".next/cache/turbopack"), { recursive: true });
    await writeFile(path.join(root, ".next/cache/turbopack/keep.txt"), "KEEP");
    active -= 1;
    return { exitCode: 0 };
  });
  assert.equal(calls, 2);
  assert.equal(results[0].cacheBefore.state, "cache-directory-absent");
  assert.equal(results[1].cacheBefore.state, "cache-directory-present");
  assert.match(results[1].runCondition, /hits not verified/);
  assert.equal(await readFile(path.join(root, ".next/cache/turbopack/keep.txt"), "utf8"), "KEEP");
});

test("a failed build ends the sequence; an existing lock is never removed", async (t) => {
  const root = await buildFixture(t);
  let calls = 0;
  const results = await measureBuildRuns({ projectRoot: root, runs: 3 }, async () => { calls += 1; return { exitCode: 2 }; });
  assert.equal(calls, 1);
  assert.equal(results[0].exitCode, 2);
  await mkdir(path.join(root, ".next"));
  await writeFile(path.join(root, ".next/lock"), "BUSY");
  await assert.rejects(measureBuildRuns({ projectRoot: root }, () => assert.fail("Existing build must not be interrupted")), /build lock/);
  assert.equal(await readFile(path.join(root, ".next/lock"), "utf8"), "BUSY");
});

test("HTTP probing measures an existing server without starting/stopping it", async (t) => {
  await assert.rejects(probeHttp(new URL("http://example.com/create/")), /loopback HTTP/);
  const server = createServer((_request, response) => response.end("hello"));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => closeServer(server));
  const url = new URL(`http://127.0.0.1:${server.address().port}/create/`);
  const result = await probeHttp(url);
  assert.equal(result.status, 200);
  assert.equal(result.bytes, 5);
  assert.ok(result.responseHeadersMs >= 0);
  assert.ok(result.totalMs >= result.responseHeadersMs);
  assert.equal((await probeHttp(url)).status, 200);
});
