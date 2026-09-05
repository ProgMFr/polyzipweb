import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { readZipArchive } from "./zip";
import { readZipMetadata } from "./zip-metadata";

const fixtureDirectory = fileURLToPath(new URL("../../../docs/verification/dart-archive-4.0.9/", import.meta.url));
const generatorDirectory = fileURLToPath(new URL("../../../docs/verification/dart_archive_fixture_generator/", import.meta.url));
const sources = {
  "notes/ascii.txt": "PolyZip fixture: ASCII payload.\n",
  "notes/رسالة.txt": "هذه رسالة اختبار من PolyZip.\n",
};
const archives = [
  ["add-file-deflate.zip", 8],
  ["stream-deflate.zip", 8],
  ["stream-store.zip", 0],
] as const;
const frozenHashes = {
  "add-file-deflate.zip": "feb2b5ac0b2b3db960db0713b2b18f874268d3356e5f8c2f855e6346aef05116",
  "stream-deflate.zip": "feb2b5ac0b2b3db960db0713b2b18f874268d3356e5f8c2f855e6346aef05116",
  "stream-store.zip": "d1c6171d5368047ce9faa22ce5291fd5a22d4ada174f7a5670cc6f3df5e44d10",
  "empty-directory.zip": "66ad15e25767085735c75cad40caf0bf08bb88dfa3a75b5e7bb53d1f4b70ea1f",
};

function checkPayloadFixture(directory: string, name: string, method: 0 | 8) {
  const bytes = readFileSync(join(directory, name));
  const entries = readZipArchive(bytes);
  const metadata = readZipMetadata(bytes);
  expect(entries.map((entry) => entry.name)).toEqual(Object.keys(sources));
  for (const entry of entries) {
    const content = sources[entry.name as keyof typeof sources];
    expect(entry.isDirectory).toBe(false);
    expect(new TextDecoder().decode(entry.data)).toBe(content);
    expect(entry.size).toBe(Buffer.byteLength(content, "utf8"));
  }
  expect(metadata.map((entry) => entry.compression)).toEqual([method, method]);

  // Assert producer details directly from frozen bytes, not inferred API names:
  // both Dart stream paths write known sizes, UTF-8 names and no bit-3 descriptor.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let local = 0;
  for (const entry of metadata) {
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    expect(view.getUint16(local + 4, true)).toBe(20);
    expect(view.getUint16(local + 6, true)).toBe(0x0800);
    expect(view.getUint32(local + 18, true)).toBe(entry.compressedSize);
    expect(view.getUint32(local + 22, true)).toBe(entry.originalSize);
    local = entry.dataOffset + entry.compressedSize;
  }
}

function checkEmptyDirectory(directory: string) {
  const bytes = readFileSync(join(directory, "empty-directory.zip"));
  expect(readZipArchive(bytes)).toEqual([
    { name: "empty/", size: 0, compressedSize: 0, isDirectory: true, data: undefined },
  ]);
  expect(readZipMetadata(bytes)[0].compression).toBe(8);
}

describe("frozen Dart archive 4.0.9 ZIP payloads", () => {
  it.each(archives)("opens %s with ASCII and Arabic paths/content", (name, method) => {
    checkPayloadFixture(fixtureDirectory, name, method);
  });

  it("accepts Dart's zero-byte deflated empty-directory entry", () => {
    checkEmptyDirectory(fixtureDirectory);
  });

  it("records exact producer version, public inputs and ZIP-only verification scope", () => {
    const provenance = JSON.parse(readFileSync(join(fixtureDirectory, "provenance.json"), "utf8"));
    expect(provenance.archivePackageVersion).toBe("4.0.9");
    expect(provenance.inputs).toEqual(sources);
    expect(provenance.scope).toBe("ZIP payload compatibility only, not a full encrypted V2 fixture.");
    expect(provenance.dataDescriptors).toBe(false);
  });

  it("keeps the recorded real-producer fixture bytes frozen", () => {
    for (const [name, hash] of Object.entries(frozenHashes)) {
      const bytes = readFileSync(join(fixtureDirectory, name));
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(hash);
    }
  });
});

// Opt-in producer integration checks; normal app tests consume frozen output and
// do not need a Dart install or run dependency resolution/network operations.
const dart = process.env.POLYZIP_DART;
describe.skipIf(!dart)("Dart fixture generator CLI", () => {
  function run(...args: string[]) {
    if (!dart) throw new Error("Set POLYZIP_DART to an installed Dart executable.");
    const result = spawnSync(dart, ["run", "bin/dart_archive_fixture_generator.dart", ...args], {
      cwd: generatorDirectory,
      encoding: "utf8",
      timeout: 30_000,
      windowsHide: true,
    });
    if (result.error) throw result.error;
    return result;
  }

  it("provides runnable help and fails invalid arguments with usage status", () => {
    const help = run("--help");
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("dart run bin/dart_archive_fixture_generator.dart");
    expect(help.stdout).toContain("--output");
    for (const args of [[], ["--output", "relative-fixtures"], ["--unknown"]]) {
      const invalid = run(...args);
      expect(invalid.status).toBe(64);
      expect(invalid.stderr).toContain("Fixture generation failed");
    }
  }, 60_000);

  it("generates real package output and refuses to overwrite existing fixtures", () => {
    const temporary = mkdtempSync(join(tmpdir(), "polyzip-dart-fixtures-"));
    try {
      const output = join(temporary, "fixtures");
      const generated = run("--output", output);
      expect(generated.stderr).toBe("");
      expect(generated.status).toBe(0);
      expect(generated.stdout).toContain("Generated four synthetic ZIP fixtures");
      for (const [name, method] of archives) checkPayloadFixture(output, name, method);
      checkEmptyDirectory(output);
      const artifact = join(output, "add-file-deflate.zip");
      const before = createHash("sha256").update(readFileSync(artifact)).digest("hex");
      const repeat = run("--output", output);
      expect(repeat.status).toBe(73);
      expect(repeat.stderr).toContain("refusing to overwrite");
      expect(createHash("sha256").update(readFileSync(artifact)).digest("hex")).toBe(before);
    } finally {
      // Delete only this test's mkdtemp-created child, never the temp root.
      if (dirname(resolve(temporary)) !== resolve(tmpdir())) throw new Error("Unexpected temporary fixture path.");
      rmSync(temporary, { recursive: true, force: true });
    }
  }, 60_000);
});
