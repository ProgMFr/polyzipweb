/** Test/benchmark adapter only. Never imported into browser/Worker modules. */
import { closeSync, openSync, readSync, writeSync, openAsBlob, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertByteLimit } from "../limits";
import type { ScratchFile, ScratchSpace } from "../disk-storage";

export function nodeDiskSpace(): ScratchSpace & { maxRead: number; maxWrite: number; count: number; directory: string } {
  const directory = mkdtempSync(join(tmpdir(), "polyzip-engine-test-"));
  const files = new Set<ScratchFile>();
  let next = 0;
  const space = {
    directory, maxRead: 0, maxWrite: 0,
    get count() { return files.size; },
    async ensureCapacity() {},
    async create(limit: number) {
      const path = join(directory, `${++next}.tmp`);
      let fd: number | null = openSync(path, "w+");
      let size = 0;
      const file: ScratchFile = {
        get size() { return size; },
        write(bytes) {
          assertByteLimit(size + bytes.length, limit, "Test output");
          space.maxWrite = Math.max(space.maxWrite, bytes.length);
          for (let offset = 0; offset < bytes.length;) {
            const written = writeSync(fd!, bytes, offset, bytes.length - offset, size);
            if (!written) throw new Error("Short write");
            offset += written; size += written;
          }
        },
        read(offset, length) {
          space.maxRead = Math.max(space.maxRead, length);
          const bytes = new Uint8Array(length);
          for (let done = 0; done < length;) {
            const count = readSync(fd!, bytes, done, length - done, offset + done);
            if (!count) throw new Error("Short read");
            done += count;
          }
          return bytes;
        },
        async blob() {
          if (fd !== null) closeSync(fd);
          fd = null;
          return openAsBlob(path);
        },
        async remove() {
          if (!files.has(file)) return;
          if (fd !== null) closeSync(fd);
          fd = null;
          rmSync(path); // Exact test-created file, never a caller path.
          files.delete(file);
        },
      };
      files.add(file);
      return file;
    },
    async dispose() {
      for (const file of [...files]) await file.remove();
      // Non-recursive: proves every owned file was explicitly removed above.
      const { rmdirSync } = await import("node:fs");
      rmdirSync(directory);
    },
  };
  return space;
}
