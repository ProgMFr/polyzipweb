import { describe, expect, it, vi } from "vitest";

import { MAX_ARCHIVE_ENTRIES, MAX_HIDDEN_FILE_BYTES } from "@/lib/vault/limits";
import type { BrowserFileSource } from "@/lib/vault/zip";
import { appendSources } from "./file-selection";

function fileAt(path: string, size = 4) {
  const normalized = path.replaceAll("\\", "/");
  const file = new File([], normalized.split("/").pop()!);
  Object.defineProperty(file, "webkitRelativePath", { value: path.includes("/") || path.includes("\\") ? path : "" });
  Object.defineProperty(file, "size", { value: size });
  vi.spyOn(file, "arrayBuffer").mockRejectedValue(new Error("Selection must not read file bytes"));
  return file;
}

const collisions = [
  ["exact", "notes/private.txt", "notes/private.txt"],
  ["case-only", "notes/Private.txt", "NOTES/private.TXT"],
  ["NFC", "notes/caf\u00e9.txt", "notes/cafe\u0301.txt"],
  ["separators", "notes/private.txt", "notes\\private.txt"],
] as const;

describe("appendSources", () => {
  it("adds normalized folder paths and leaves the existing selection and File objects unchanged", () => {
    const originalFile = fileAt("original.txt");
    const current = Object.freeze([Object.freeze({ file: originalFile, path: "original.txt" })]);
    const incoming = fileAt("notes\\cafe\u0301.txt");
    const result = appendSources(current, Object.freeze([incoming]));
    expect(result).not.toBe(current);
    expect(result[0]).toBe(current[0]);
    expect(result[1]).toEqual({ file: incoming, path: "notes/caf\u00e9.txt" });
    expect(current).toEqual([{ file: originalFile, path: "original.txt" }]);
    expect(incoming.webkitRelativePath).toBe("notes\\cafe\u0301.txt");
    expect(originalFile.arrayBuffer).not.toHaveBeenCalled();
    expect(incoming.arrayBuffer).not.toHaveBeenCalled();
  });

  it.each(collisions)("rejects %s collisions with the current selection without replacing a file", (_kind, first, second) => {
    const existingFile = fileAt(first);
    const incoming = fileAt(second);
    const current = Object.freeze(appendSources([], [existingFile]));
    const snapshot = current.slice();
    expect(() => appendSources(current, [incoming])).toThrowError(expect.objectContaining({ code: "unsafe-archive" }));
    expect(current).toEqual(snapshot);
    expect(current[0].file).toBe(existingFile);
    expect(incoming.arrayBuffer).not.toHaveBeenCalled();
  });

  it.each(collisions)("rejects an entire batch for a %s collision within the new batch", (_kind, first, second) => {
    const current = Object.freeze(appendSources([], [fileAt("keep.txt")]));
    const snapshot = current.slice();
    const files = [fileAt(first), fileAt(second)];
    expect(() => appendSources(current, files)).toThrowError(expect.objectContaining({ code: "unsafe-archive" }));
    expect(current).toEqual(snapshot);
    for (const file of files) expect(file.arrayBuffer).not.toHaveBeenCalled();
  });

  it("rejects a slash-normalized collision even when current input came from a noncanonical source", () => {
    const current: readonly BrowserFileSource[] = Object.freeze([
      Object.freeze({ file: fileAt("notes/private.txt"), path: "notes\\private.txt" }),
    ]);
    expect(() => appendSources(current, [fileAt("notes/private.txt")])).toThrowError(expect.objectContaining({ code: "unsafe-archive" }));
    expect(current[0].path).toBe("notes\\private.txt");
  });

  it.each(["../secret.txt", "folder/../secret.txt", "folder//secret.txt", "folder/CON.txt"])("rejects unsafe path %s atomically", (path) => {
    const current = Object.freeze(appendSources([], [fileAt("keep.txt")]));
    const valid = fileAt("valid.txt");
    const unsafe = fileAt(path);
    expect(() => appendSources(current, [valid, unsafe])).toThrowError(expect.objectContaining({ code: "unsafe-archive" }));
    expect(current).toHaveLength(1);
    expect(current[0].path).toBe("keep.txt");
    expect(valid.arrayBuffer).not.toHaveBeenCalled();
  });

  it("accepts exactly 500 MiB of hidden files and rejects exceeding it without allocating file bytes", () => {
    const current = Object.freeze(appendSources([], [fileAt("existing.bin", MAX_HIDDEN_FILE_BYTES - 1)]));
    const finalByte = fileAt("last.bin", 1);
    const exact = appendSources(current, [finalByte]);
    expect(exact).toHaveLength(2);
    expect(exact.reduce((sum, source) => sum + source.file.size, 0)).toBe(MAX_HIDDEN_FILE_BYTES);
    expect(() => appendSources(current, [fileAt("too-large.bin", 2)])).toThrowError(expect.objectContaining({ code: "size-limit-exceeded" }));
    expect(current).toHaveLength(1);
    expect(finalByte.arrayBuffer).not.toHaveBeenCalled();
  });

  it("rejects an oversized batch atomically after an earlier valid addition", () => {
    const current = Object.freeze(appendSources([], [fileAt("keep.txt", 1)]));
    const earlierValidFile = fileAt("valid.txt", 1);
    const oversized = fileAt("huge.bin", MAX_HIDDEN_FILE_BYTES);
    expect(() => appendSources(current, [earlierValidFile, oversized])).toThrowError(expect.objectContaining({ code: "size-limit-exceeded" }));
    expect(current).toHaveLength(1);
    expect(current[0].path).toBe("keep.txt");
    expect(oversized.arrayBuffer).not.toHaveBeenCalled();
  });

  it("allows10,000 entries and rejects a further entry without mutating the previous selection", () => {
    const empty = fileAt("empty.bin", 0);
    const current = Object.freeze(Array.from({ length: MAX_ARCHIVE_ENTRIES - 1 }, (_, index) => ({ file: empty, path: `folder/${index}.bin` })));
    const complete = appendSources(current, [fileAt("last.bin", 0)]);
    expect(complete).toHaveLength(MAX_ARCHIVE_ENTRIES);
    expect(current).toHaveLength(MAX_ARCHIVE_ENTRIES - 1);
    expect(() => appendSources(complete, [fileAt("too-many.bin", 0)])).toThrowError(expect.objectContaining({ code: "size-limit-exceeded" }));
    expect(complete).toHaveLength(MAX_ARCHIVE_ENTRIES);
    expect(empty.arrayBuffer).not.toHaveBeenCalled();
  });
});
