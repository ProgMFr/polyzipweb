// Shared lifecycle code only: safe to import on the main thread (no codecs).
export const TEMP_ROOT = "polyzip-transient-v1";
export const validStorageId = (id: string) => /^[a-f0-9-]{36}$/.test(id);
export const storageLock = (id: string) => `${TEMP_ROOT}:${id}`;

export function diskStorageAvailable() {
  return typeof navigator !== "undefined" &&
    typeof navigator.storage?.getDirectory === "function" &&
    typeof navigator.locks?.request === "function" &&
    typeof FileSystemFileHandle !== "undefined" &&
    "createSyncAccessHandle" in FileSystemFileHandle.prototype;
}

/** Only our namespaced, validated session directory is ever removed. */
export async function cleanupStorageSession(id: string) {
  if (!validStorageId(id) || typeof navigator === "undefined" || !navigator.storage?.getDirectory || !navigator.locks) return;
  try {
    await navigator.locks.request(storageLock(id), async () => {
      const root = await navigator.storage.getDirectory();
      const temp = await root.getDirectoryHandle(TEMP_ROOT);
      await temp.removeEntry(id, { recursive: true });
    });
  } catch {
    // Aborted/tab-crashed sessions are swept under exclusive locks next use.
    // Never delete another tab's active session to recover disk space.
  }
}
