import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const defaultDirectory = fileURLToPath(new URL("../out/", import.meta.url));
const loopback = "127.0.0.1";
const mimeTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".mjs", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".map", "application/json; charset=utf-8"],
  [".txt", "text/plain; charset=utf-8"],
  [".rsc", "text/x-component; charset=utf-8"],
  [".xml", "application/xml; charset=utf-8"],
  [".webmanifest", "application/manifest+json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".gif", "image/gif"],
  [".webp", "image/webp"],
  [".avif", "image/avif"],
  [".ico", "image/x-icon"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
  [".ttf", "font/ttf"],
  [".otf", "font/otf"],
  [".wasm", "application/wasm"],
  [".pdf", "application/pdf"],
  [".zip", "application/zip"],
]);

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isContained(directory, target) {
  const relative = path.relative(directory, target);
  return relative === "" || (
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

// Validate before URL/path normalization can erase encoded traversal segments.
export function parseRequestTarget(target) {
  if (!target?.startsWith("/") || target.startsWith("//")) {
    throw new RequestError(400, "Invalid request path.");
  }
  const queryIndex = target.indexOf("?");
  const rawPath = queryIndex === -1 ? target : target.slice(0, queryIndex);
  const search = queryIndex === -1 ? "" : target.slice(queryIndex);
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    throw new RequestError(400, "Invalid path encoding.");
  }
  if (/[\\\u0000-\u001f\u007f:<>"|?*]/u.test(decoded) || /%2f|%5c/i.test(rawPath)) {
    throw new RequestError(400, "Invalid request path.");
  }
  const segments = decoded.split("/").filter(Boolean);
  if (segments.some((segment) => segment.startsWith(".") || /[. ]$/.test(segment))) {
    throw new RequestError(403, "Forbidden path.");
  }
  return { rawPath, search, segments };
}

async function findContained(directory, candidate) {
  if (!isContained(directory, candidate)) throw new RequestError(403, "Forbidden path.");
  try {
    const resolved = await realpath(candidate);
    // Also reject symlinks/junctions that leave the exported build.
    if (!isContained(directory, resolved)) throw new RequestError(403, "Forbidden path.");
    return { filename: resolved, metadata: await stat(resolved) };
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw error;
  }
}

function setCommonHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  // Preview the latest build without stale browser-cached HTML/chunks.
  response.setHeader("Cache-Control", "no-store");
}

function sendText(request, response, status, text) {
  const body = Buffer.from(`${text}\n`);
  response.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": body.byteLength,
  });
  response.end(request.method === "HEAD" ? undefined : body);
}

async function sendFile(request, response, file, status = 200) {
  response.writeHead(status, {
    "Content-Type": mimeTypes.get(path.extname(file.filename).toLowerCase()) ?? "application/octet-stream",
    "Content-Length": file.metadata.size,
  });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  await pipeline(createReadStream(file.filename), response);
}

export async function createPreviewServer(directory = defaultDirectory) {
  let root;
  try {
    root = await realpath(directory);
    const index = await findContained(root, path.join(root, "index.html"));
    if (!index?.metadata.isFile()) throw new Error("Missing index.html");
  } catch {
    throw new Error('No static build found in out/. Run "npm run build" before "npm run preview".');
  }

  const server = createServer((request, response) => {
    setCommonHeaders(response);
    void (async () => {
      let hostname;
      try {
        const host = new URL(`http://${request.headers.host ?? ""}`);
        if (host.username || host.password || host.pathname !== "/" || host.search || host.hash) {
          throw new Error("Invalid Host header");
        }
        hostname = host.hostname;
      } catch {
        throw new RequestError(400, "Invalid Host header.");
      }
      if (hostname !== loopback && hostname !== "localhost") {
        throw new RequestError(403, "Only loopback hosts are allowed.");
      }
      if (request.method !== "GET" && request.method !== "HEAD") {
        response.setHeader("Allow", "GET, HEAD");
        sendText(request, response, 405, "Method not allowed.");
        return;
      }
      const target = parseRequestTarget(request.url);
      let file = await findContained(root, path.join(root, ...target.segments));
      if (file?.metadata.isDirectory()) {
        if (!target.rawPath.endsWith("/")) {
          response.writeHead(308, {
            Location: `${target.rawPath}/${target.search}`,
            "Content-Length": "0",
          });
          response.end();
          return;
        }
        file = await findContained(root, path.join(file.filename, "index.html"));
      }
      if (file?.metadata.isFile()) {
        await sendFile(request, response, file);
        return;
      }
      const notFound = await findContained(root, path.join(root, "404.html"));
      if (notFound?.metadata.isFile()) await sendFile(request, response, notFound, 404);
      else sendText(request, response, 404, "Not found.");
    })().catch((error) => {
      if (response.headersSent || response.destroyed) {
        response.destroy();
        return;
      }
      sendText(request, response, error instanceof RequestError ? error.status : 500,
        error instanceof RequestError ? error.message : "Unable to serve this file.");
    });
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  return server;
}

export async function startPreview({ directory = defaultDirectory, port = 4173 } = {}) {
  const server = await createPreviewServer(directory);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, loopback, () => {
      server.off("error", reject);
      resolve();
    });
  });
  return { server, url: `http://${loopback}:${server.address().port}` };
}

export function parsePreviewArgs(args, envPort = process.env.PORT) {
  const { values } = parseArgs({
    args,
    options: { port: { type: "string", short: "p" }, help: { type: "boolean", short: "h" } },
  });
  const value = values.port ?? envPort ?? "4173";
  if (!/^\d+$/.test(value) || Number(value) > 65_535) {
    throw new Error("Port must be a number from 0 to 65535.");
  }
  return { port: Number(value), help: values.help ?? false };
}

async function main() {
  const options = parsePreviewArgs(process.argv.slice(2));
  if (options.help) {
    console.log("Usage: npm run preview -- [--port 4173]\nServes the existing out/ build on 127.0.0.1 only. Ctrl+C stops this preview.");
    return;
  }
  const { server, url } = await startPreview(options);
  console.log(`PolyZip static preview: ${url}/create/\nLocal-only; serving out/. Rebuild after source changes. Press Ctrl+C to stop.`);
  const stop = () => {
    server.close();
    server.closeAllConnections();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.code === "EADDRINUSE"
      ? "Preview port is already in use. Choose another with --port. The existing process was not stopped."
      : error.message);
    process.exitCode = 1;
  });
}
