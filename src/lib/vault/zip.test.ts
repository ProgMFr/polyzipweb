import { Zip, ZipPassThrough, zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";

import { concatBytes, UTF8 } from "./bytes";
import { MAX_ARCHIVE_ENTRIES, MAX_IN_MEMORY_BYTES } from "./limits";
import { createZipArchive, readZipArchive, type BrowserFileSource } from "./zip";

// Object-based ZIP builders overwrite exact duplicate keys. The streaming
// builder deliberately retains duplicate central-directory entries for tests.
function zipFixture(paths: readonly string[]) {
  const chunks: Uint8Array[] = [];
  const archive = new Zip((error, bytes) => {
    if (error) throw error;
    chunks.push(bytes);
  });
  for (const path of paths) {
    const entry = new ZipPassThrough(path);
    archive.add(entry);
    entry.push(path.endsWith("/") ? new Uint8Array() : UTF8.encode(`content: ${path}`), true);
  }
  archive.end();
  return concatBytes(...chunks);
}

function sourceFixture(paths: readonly string[]) {
  const read = vi.fn(async () => UTF8.encode("private test content").buffer);
  const sources = paths.map((path) => ({
    path,
    file: { name: path, size: 20, arrayBuffer: read } as unknown as File,
  }));
  return { sources, read };
}

const collisionCases = [
  ["exact paths", ["notes/private.txt", "notes/private.txt"]],
  ["case-only paths", ["notes/Private.txt", "NOTES/private.TXT"]],
  ["Unicode normalization", ["notes/caf\u00e9.txt", "notes/cafe\u0301.txt"]],
  ["normalized separators", ["notes/private.txt", "notes\\private.txt"]],
  ["file used as a parent", ["notes", "notes/private.txt"]],
  ["parent added after a child", ["notes/private.txt", "NOTES"]],
] as const;

describe("portable ZIP paths", () => {
  it.each(collisionCases)("rejects %s before reading source bytes", async (_label, paths) => {
    const { sources, read } = sourceFixture(paths);
    await expect(createZipArchive(sources)).rejects.toMatchObject({ code: "unsafe-archive" });
    expect(read).not.toHaveBeenCalled();
  });

  it.each(collisionCases)("rejects %s in an opened archive", (_label, paths) => {
    expect(() => readZipArchive(zipFixture(paths))).toThrowError(
      expect.objectContaining({ code: "unsafe-archive" }),
    );
  });

  it.each([
    ["notes/", "NOTES/"],
    ["notes", "notes/"],
    ["notes/", "NOTES"],
  ])("rejects duplicate directory/file identities: %s, %s", (...paths) => {
    expect(() => readZipArchive(zipFixture(paths))).toThrowError(
      expect.objectContaining({ code: "unsafe-archive" }),
    );
  });

  it.each([
    "../secret.txt",
    "notes/../secret.txt",
    "/secret.txt",
    "C:\\secret.txt",
    "\\\\server\\secret.txt",
    "notes//secret.txt",
    "notes/./secret.txt",
    "notes/CON.txt",
    "notes/secret.txt ",
    "notes/secret.txt.",
  ])("rejects zip-slip and nonportable path %s on create and open", async (path) => {
    const { sources, read } = sourceFixture([path]);
    await expect(createZipArchive(sources)).rejects.toMatchObject({ code: "unsafe-archive" });
    expect(read).not.toHaveBeenCalled();
    expect(() => readZipArchive(zipFixture([path]))).toThrowError(
      expect.objectContaining({ code: "unsafe-archive" }),
    );
  });

  it.each([
    ["notes/", "notes/رسالة.txt", "notes/cafe\u0301.txt"],
    ["notes/رسالة.txt", "notes/cafe\u0301.txt", "notes/"],
  ])("allows an explicit directory before or after its children", (...paths) => {
    const entries = readZipArchive(zipFixture(paths));
    expect(entries).toHaveLength(3);
    expect(entries.find((entry) => entry.name === "notes/")?.isDirectory).toBe(true);
    expect(entries.find((entry) => entry.name === "notes/caf\u00e9.txt")?.data).toBeDefined();
    expect(new TextDecoder().decode(entries.find((entry) => entry.name === "notes/رسالة.txt")?.data))
      .toBe("content: notes/رسالة.txt");
  });

  it("round-trips distinct safe source files without losing data", async () => {
    const sources = ["notes/one.txt", "notes/two.txt"].map((path) => ({
      path,
      file: new File([path], path),
    }));
    const entries = readZipArchive(await createZipArchive(sources));
    expect(entries.map((entry) => [entry.name, new TextDecoder().decode(entry.data)]))
      .toEqual(sources.map((source) => [source.path, source.path]));
  });
});

describe("ZIP resource policy", () => {
  it("rejects too many sources before reading bytes", async () => {
    const { sources, read } = sourceFixture(["file.txt"]);
    const tooMany = Array<BrowserFileSource>(MAX_ARCHIVE_ENTRIES + 1).fill(sources[0]);
    await expect(createZipArchive(tooMany)).rejects.toMatchObject({ code: "size-limit-exceeded" });
    expect(read).not.toHaveBeenCalled();
  });

  it("rejects a declared expansion above the cap before allocating its output", () => {
    const archive = zipSync({ "small.txt": UTF8.encode("small") });
    const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
    // Locate the central directory from the EOCD, then forge only the claimed
    // uncompressed size. No oversized source buffer is required for this test.
    const directoryOffset = view.getUint32(archive.length - 22 + 16, true);
    view.setUint32(directoryOffset + 24, MAX_IN_MEMORY_BYTES + 1, true);
    expect(() => readZipArchive(archive)).toThrowError(
      expect.objectContaining({ code: "size-limit-exceeded" }),
    );
  });

  it("rejects suspiciously high expansion ratios", () => {
    const archive = zipSync({ "bomb.txt": new Uint8Array(8 * 1024 * 1024 + 1) });
    expect(() => readZipArchive(archive)).toThrowError(
      expect.objectContaining({ code: "unsafe-archive" }),
    );
  });

  it("rejects a truncated archive", () => {
    const archive = zipFixture(["notes.txt"]);
    expect(() => readZipArchive(archive.subarray(0, archive.length - 12))).toThrowError(
      expect.objectContaining({ code: "corrupt-archive" }),
    );
  });
});
