import { afterEach, describe, expect, it, vi } from "vitest";
import { createDiskStorage } from "./disk-storage";
import { cleanupStorageSession, diskStorageAvailable, storageLock, TEMP_ROOT } from "./temp-storage";

class Directory {
  directories = new Map<string, Directory>();
  files = new Map<string, Uint8Array>();
  locked = new Set<string>();
  getDirectoryHandle = vi.fn(async (name: string, options?: { create?: boolean }) => {
    if (!this.directories.has(name)) {
      if (!options?.create) throw new DOMException("Missing", "NotFoundError");
      this.directories.set(name, new Directory());
    }
    return this.directories.get(name)!;
  });
  getFileHandle = vi.fn(async (name: string) => {
    this.files.set(name, new Uint8Array(0));
    return {
      createSyncAccessHandle: async () => {
        this.locked.add(name);
        return {
          write: (bytes: Uint8Array, { at }: { at: number }) => {
            const written = Math.min(7, bytes.length); // Deliberately short IO.
            const current = this.files.get(name)!;
            const updated = new Uint8Array(Math.max(current.length, at + written));
            updated.set(current); updated.set(bytes.subarray(0, written), at);
            this.files.set(name, updated);
            return written;
          },
          read: (bytes: Uint8Array, { at }: { at: number }) => {
            const data = this.files.get(name)!.subarray(at, at + Math.min(5, bytes.length));
            bytes.set(data); return data.length;
          },
          flush: vi.fn(),
          close: () => this.locked.delete(name),
        };
      },
      getFile: async () => {
        if (this.locked.has(name)) throw new Error("Sync handle must be closed first");
        return new Blob([this.files.get(name)! as Uint8Array<ArrayBuffer>]);
      },
    };
  });
  removeEntry = vi.fn(async (name: string) => {
    if (this.locked.has(name)) throw new DOMException("Locked", "NoModificationAllowedError");
    this.files.delete(name); this.directories.delete(name);
  });
  async *keys() { yield* this.directories.keys(); yield* this.files.keys(); }
}

function environment() {
  const root = new Directory();
  const locks = new Map<string, Promise<void>>();
  const navigatorMock = {
    storage: { getDirectory: async () => root, estimate: vi.fn(async () => ({ quota: 2 ** 32, usage: 0 })) },
    locks: {
      request: vi.fn(async (name: string, optionsOrCallback: unknown, maybeCallback?: (lock: object | null) => Promise<unknown>) => {
        const callback = (maybeCallback ?? optionsOrCallback) as (lock: object | null) => Promise<unknown>;
        if (locks.has(name) && maybeCallback) return callback(null);
        while (locks.has(name)) await locks.get(name);
        let release!: () => void;
        locks.set(name, new Promise<void>((resolve) => { release = resolve; }));
        try { return await callback({ name }); } finally { locks.delete(name); release(); }
      }),
    },
  };
  vi.stubGlobal("navigator", navigatorMock);
  vi.stubGlobal("FileSystemFileHandle", class { createSyncAccessHandle() {} });
  return { root, locks, navigatorMock };
}
afterEach(() => vi.unstubAllGlobals());

describe("OPFS ownership and bounded IO", () => {
  it("handles short IO, seals snapshots, cleans exact files and releases its lock", async () => {
    const { root, locks } = environment();
    expect(diskStorageAvailable()).toBe(true);
    const id = crypto.randomUUID();
    const space = await createDiskStorage(id);
    expect(locks.has(storageLock(id))).toBe(true);
    const file = await space.create(50);
    const data = new Uint8Array(37).map((_, index) => index);
    file.write(data);
    expect(file.size).toBe(37);
    expect(file.read(2, 31)).toEqual(data.slice(2, 33));
    expect(() => file.write(new Uint8Array(14))).toThrow(/limit/);
    expect(new Uint8Array(await (await file.blob()).arrayBuffer())).toEqual(data);
    expect(() => file.write(new Uint8Array(1))).toThrow(/closed/);
    await space.dispose();
    expect(locks.has(storageLock(id))).toBe(false);
    expect(root.directories.get(TEMP_ROOT)!.directories.has(id)).toBe(false);
  });

  it("checks available storage before work and preserves unrelated site data", async () => {
    const { root, navigatorMock } = environment();
    const unrelated = await root.getDirectoryHandle("user-documents", { create: true });
    const space = await createDiskStorage(crypto.randomUUID());
    navigatorMock.storage.estimate.mockResolvedValue({ quota: 10, usage: 5 });
    await expect(space.ensureCapacity(100)).rejects.toMatchObject({ code: "size-limit-exceeded" });
    await space.dispose();
    expect(root.directories.get("user-documents")).toBe(unrelated);
    expect(root.removeEntry).not.toHaveBeenCalled();
  });

  it("sweeps crash leftovers but never removes a live session in another tab", async () => {
    const { root } = environment();
    const activeId = crypto.randomUUID(), staleId = crypto.randomUUID();
    const active = await createDiskStorage(activeId);
    const temp = root.directories.get(TEMP_ROOT)!;
    await temp.getDirectoryHandle(staleId, { create: true });
    await temp.getDirectoryHandle("unrelated", { create: true });
    const fresh = await createDiskStorage(crypto.randomUUID());
    expect(temp.directories.has(activeId)).toBe(true);
    expect(temp.directories.has(staleId)).toBe(false);
    expect(temp.directories.has("unrelated")).toBe(true);
    await fresh.dispose(); await active.dispose();
  });

  it("cancellation cleanup waits for Worker ownership to be released", async () => {
    const { root } = environment();
    const id = crypto.randomUUID();
    const space = await createDiskStorage(id);
    const temp = root.directories.get(TEMP_ROOT)!;
    const cleanup = cleanupStorageSession(id);
    await Promise.resolve();
    expect(temp.directories.has(id)).toBe(true);
    await space.dispose();
    await cleanup;
    expect(temp.directories.has(id)).toBe(false);
    const calls = temp.removeEntry.mock.calls.length;
    await cleanupStorageSession("../user-documents");
    expect(temp.removeEntry.mock.calls).toHaveLength(calls);
  });
});
