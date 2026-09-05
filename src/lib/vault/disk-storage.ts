import { VaultError } from "./errors";
import { assertByteLimit, STREAM_CHUNK_BYTES } from "./limits";
import { TEMP_ROOT, storageLock, validStorageId } from "./temp-storage";

export interface ScratchFile {
  readonly size: number;
  write(bytes: Uint8Array): void;
  read(offset: number, length: number): Uint8Array<ArrayBuffer>;
  blob(): Promise<Blob>;
  remove(): Promise<void>;
}
export interface ScratchSpace {
  create(limit: number): Promise<ScratchFile>;
  ensureCapacity(bytes: number): Promise<void>;
  dispose(): Promise<void>;
}
interface SyncAccess {
  read(buffer: Uint8Array, options: { at: number }): number;
  write(buffer: Uint8Array, options: { at: number }): number;
  flush(): void;
  close(): void;
}
type SyncFile = FileSystemFileHandle & { createSyncAccessHandle(): Promise<SyncAccess> };
type IterableDirectory = FileSystemDirectoryHandle & { keys(): AsyncIterableIterator<string> };

export async function createDiskStorage(id: string): Promise<ScratchSpace> {
  if (!validStorageId(id)) throw new VaultError("operation-failed", "Invalid temporary storage session.");
  let release!: () => void;
  let acquired!: () => void;
  let failed!: (error: unknown) => void;
  const ready = new Promise<void>((resolve, reject) => { acquired = resolve; failed = reject; });
  const held = new Promise<void>((resolve) => { release = resolve; });
  const lockTask = navigator.locks.request(storageLock(id), async () => { acquired(); await held; });
  void lockTask.catch(failed);
  await ready;
  try {
    const root = await navigator.storage.getDirectory();
    const temp = await root.getDirectoryHandle(TEMP_ROOT, { create: true }) as IterableDirectory;
    // Recover after crashes without racing other tabs/workflows. No timestamps
    // or guessed "stale" ages: an unowned exclusive session lock is required.
    for await (const name of temp.keys()) {
      if (name === id || !validStorageId(name)) continue;
      await navigator.locks.request(storageLock(name), { ifAvailable: true }, async (lock) => {
        if (lock) await temp.removeEntry(name, { recursive: true }).catch(() => {});
      });
    }
    const directory = await temp.getDirectoryHandle(id, { create: true });
    const files = new Set<ScratchFile>();
    let disposed = false;
    return {
      async ensureCapacity(bytes) {
        const { quota, usage } = await navigator.storage.estimate();
        if (quota !== undefined && usage !== undefined && quota - usage < bytes + 16 * 1024 * 1024) {
          throw new VaultError("size-limit-exceeded", "Not enough temporary browser storage. Free disk space or clear old site data, then retry.");
        }
      },
      async create(limit) {
        if (disposed) throw new VaultError("cancelled", "The operation was cancelled.");
        const name = crypto.randomUUID();
        const handle = await directory.getFileHandle(name, { create: true }) as SyncFile;
        let access: SyncAccess | null = await handle.createSyncAccessHandle();
        let size = 0;
        let removed = false;
        const file: ScratchFile = {
          get size() { return size; },
          write(bytes) {
            assertByteLimit(size + bytes.byteLength, limit, "Temporary output");
            if (!access || removed) throw new Error("Temporary file is closed");
            // write() may legally be short. Never silently produce truncation.
            for (let offset = 0; offset < bytes.length;) {
              const written = access.write(bytes.subarray(offset), { at: size });
              if (written <= 0) throw new Error("Temporary write made no progress");
              offset += written;
              size += written;
            }
          },
          read(offset, length) {
            if (!access || removed || offset < 0 || length < 0 || offset + length > size) throw new Error("Invalid temporary read");
            const bytes = new Uint8Array(length);
            for (let position = 0; position < length;) {
              const count = access.read(bytes.subarray(position), { at: offset + position });
              if (count <= 0) throw new Error("Temporary read made no progress");
              position += count;
            }
            return bytes;
          },
          async blob() {
            if (removed) throw new Error("Temporary output was removed");
            // Close before getFile; snapshots are never modified afterwards.
            access?.flush();
            access?.close();
            access = null;
            return handle.getFile();
          },
          async remove() {
            if (removed) return;
            access?.close();
            access = null;
            await directory.removeEntry(name);
            removed = true;
            files.delete(file);
          },
        };
        files.add(file);
        return file;
      },
      async dispose() {
        disposed = true;
        try {
          await Promise.all([...files].map((file) => file.remove()));
          await temp.removeEntry(id, { recursive: true });
        } finally {
          release();
          await lockTask;
        }
      },
    };
  } catch (error) {
    release();
    await lockTask;
    throw error;
  }
}

/** Blob slicing is intentional: never call arrayBuffer() on the full file. */
export async function* blobChunks(blob: Blob, chunkSize = STREAM_CHUNK_BYTES) {
  for (let offset = 0; offset < blob.size; offset += chunkSize) {
    yield new Uint8Array(await blob.slice(offset, Math.min(blob.size, offset + chunkSize)).arrayBuffer());
  }
}
