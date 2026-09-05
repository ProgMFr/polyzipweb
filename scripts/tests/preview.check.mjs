import assert from "node:assert/strict";
import { mkdir, writeFile, symlink } from "node:fs/promises";
import { request } from "node:http";
import path from "node:path";
import test from "node:test";
import { createPreviewServer, parsePreviewArgs, parseRequestTarget, startPreview } from "../preview.mjs";
import { closeServer, createFixture } from "./helpers.mjs";

async function get(port, pathname, { method = "GET", headers = {} } = {}) {
  return await new Promise((resolve, reject) => {
    // A raw request target is intentional: URL/fetch would normalize traversal first.
    const req = request({ hostname: "127.0.0.1", port, path: pathname, method, headers, agent: false }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.once("error", reject);
      response.once("end", () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
    });
    req.setTimeout(5_000, () => req.destroy(new Error("Test HTTP request timed out.")));
    req.once("error", reject);
    req.end();
  });
}

test("preview parses safe defaults and rejects invalid ports/options", () => {
  assert.deepEqual(parsePreviewArgs([], null), { port: 4173, help: false });
  assert.equal(parsePreviewArgs(["--port", "4300"], "4400").port, 4300);
  assert.equal(parsePreviewArgs([], "4400").port, 4400);
  assert.equal(parsePreviewArgs(["--help"], null).help, true);
  for (const value of ["-1", "65536", "NaN", "4.5", ""]) {
    assert.throws(() => parsePreviewArgs([`--port=${value}`], undefined));
  }
  assert.throws(() => parsePreviewArgs(["--host", "0.0.0.0"], undefined));
  assert.deepEqual(parseRequestTarget("/nested/a%20b.txt?x=1"), {
    rawPath: "/nested/a%20b.txt", search: "?x=1", segments: ["nested", "a b.txt"],
  });
});

test("missing export fails with a build instruction", async (t) => {
  const fixture = await createFixture();
  t.after(fixture.cleanup);
  await assert.rejects(createPreviewServer(path.join(fixture.directory, "out")), /npm run build/);
});

test("static preview routes, files, methods, and path boundaries", async (t) => {
  const fixture = await createFixture();
  const directory = path.join(fixture.directory, "out");
  let server;
  t.after(async () => {
    if (server) await closeServer(server);
    await fixture.cleanup();
  });
  const files = {
    "index.html": "<h1>ROOT</h1>",
    "create/index.html": "<h1>CREATE</h1>",
    "nested/child/index.html": "<h1>NESTED</h1>",
    "404.html": "<h1>NOT_FOUND</h1>",
    "_next/static/chunks/app.js": "export const loaded = true;",
    "_next/static/chunks/worker.js": "self.onmessage = () => {};",
    "assets/app.css": "body { color: white; }",
    "assets/engine.wasm": Buffer.from([0, 97, 115, 109]),
    "fonts/app.woff2": Buffer.from([1, 2, 3]),
    "manifest.webmanifest": '{"name":"PolyZip"}',
    "create/__next.create.txt": "FLIGHT_DATA",
    "assets/no-index/file.txt": "No directory listing",
    "ملف تجربة.txt": "سلام",
    ".env": "PRIVATE_EXPORTED_DOTFILE",
  };
  for (const [filename, contents] of Object.entries(files)) {
    const target = path.join(directory, filename);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, contents);
  }
  const outside = path.join(fixture.directory, "outside");
  await mkdir(outside);
  await writeFile(path.join(outside, "secret.txt"), "SECRET_MARKER");
  const started = await startPreview({ directory, port: 0 });
  server = started.server;
  const port = server.address().port;
  assert.equal(server.address().address, "127.0.0.1");

  await t.test("serves root, nested index routes, encoded filenames, and Flight assets", async () => {
    for (const [pathname, expected] of [
      ["/", "ROOT"], ["/create/", "CREATE"], ["/nested/child/", "NESTED"],
      ["/create/__next.create.txt?_rsc=123", "FLIGHT_DATA"],
      [`/${encodeURIComponent("ملف تجربة.txt")}`, "سلام"],
    ]) {
      const response = await get(port, pathname);
      assert.equal(response.status, 200, pathname);
      assert.match(response.body.toString(), new RegExp(expected));
      assert.equal(response.headers["x-content-type-options"], "nosniff");
      assert.equal(response.headers["cache-control"], "no-store");
    }
    const redirect = await get(port, "/nested/child?view=1");
    assert.equal(redirect.status, 308);
    assert.equal(redirect.headers.location, "/nested/child/?view=1");
  });

  await t.test("uses executable, Worker, font, manifest, and WASM MIME types", async () => {
    for (const [pathname, type] of [
      ["/_next/static/chunks/app.js", "text/javascript"],
      ["/_next/static/chunks/worker.js", "text/javascript"],
      ["/assets/app.css", "text/css"], ["/assets/engine.wasm", "application/wasm"],
      ["/fonts/app.woff2", "font/woff2"], ["/manifest.webmanifest", "application/manifest+json"],
    ]) {
      const response = await get(port, pathname);
      assert.equal(response.status, 200);
      assert.ok(response.headers["content-type"].startsWith(type), pathname);
    }
  });

  await t.test("HEAD has GET length but no body; unsupported methods are rejected", async () => {
    const response = await get(port, "/create/", { method: "HEAD" });
    assert.equal(response.status, 200);
    assert.equal(response.body.length, 0);
    assert.equal(Number(response.headers["content-length"]), Buffer.byteLength(files["create/index.html"]));
    const post = await get(port, "/create/", { method: "POST" });
    assert.equal(post.status, 405);
    assert.equal(post.headers.allow, "GET, HEAD");
  });

  await t.test("returns real 404s without SPA fallback or directory listings", async () => {
    for (const pathname of ["/missing/", "/assets/no-index/", "/_next/static/missing.js"]) {
      const response = await get(port, pathname);
      assert.equal(response.status, 404);
      assert.match(response.body.toString(), /NOT_FOUND/);
    }
    const head = await get(port, "/missing/", { method: "HEAD" });
    assert.equal(head.status, 404);
    assert.equal(head.body.length, 0);
  });

  await t.test("blocks traversal, encoded separators, dotfiles, ADS, and malformed paths", async () => {
    for (const pathname of [
      "/../outside/secret.txt", "/%2e%2e/outside/secret.txt", "/%252e%252e/outside/secret.txt",
      "/%2e%2e%2foutside/secret.txt", "/assets%5c..%5c..%5coutside%5csecret.txt",
      "/C:%5cWindows/win.ini", "/.env", "/assets/app.css::$DATA",
      "/assets/..%20/outside/secret.txt", "/%00secret.txt", "/bad%ZZ", "//example.com/",
    ]) {
      const response = await get(port, pathname);
      assert.ok([400, 403, 404].includes(response.status), `${pathname}: ${response.status}`);
      assert.doesNotMatch(response.body.toString(), /SECRET_MARKER|PRIVATE_EXPORTED_DOTFILE/);
    }
    assert.equal((await get(port, "/", { headers: { Host: "attacker.example" } })).status, 403);
    assert.equal((await get(port, "/", { headers: { Host: "user@127.0.0.1" } })).status, 400);
  });

  await t.test("does not follow junctions/symlinks outside out", async (st) => {
    try {
      await symlink(outside, path.join(directory, "escape"), process.platform === "win32" ? "junction" : "dir");
    } catch (error) {
      if (error.code === "EPERM" || error.code === "EACCES") { st.skip("Symlink creation is unavailable on this host."); return; }
      throw error;
    }
    const response = await get(port, "/escape/secret.txt");
    assert.equal(response.status, 403);
    assert.doesNotMatch(response.body.toString(), /SECRET_MARKER/);
  });

  await t.test("an occupied port is not stolen or stopped", async () => {
    await assert.rejects(startPreview({ directory, port }), { code: "EADDRINUSE" });
    assert.equal((await get(port, "/create/")).status, 200);
  });
});
