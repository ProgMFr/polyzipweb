import { VaultError } from "@/lib/vault/errors";
import { MAX_ARCHIVE_ENTRIES, MAX_HIDDEN_FILE_BYTES, assertByteLimit } from "@/lib/vault/limits";
import { archivePathKey, sanitizeArchivePath } from "@/lib/vault/path-policy";
import type { BrowserFileSource } from "@/lib/vault/zip";

/** Reject a conflicting batch without silently replacing any chosen file. */
export function appendSources(current: readonly BrowserFileSource[], files: readonly File[]) {
  if (current.length + files.length > MAX_ARCHIVE_ENTRIES) {
    throw new VaultError("size-limit-exceeded", `Select at most ${MAX_ARCHIVE_ENTRIES} files.`);
  }
  const next = [...current];
  const names = new Set(current.map((source) => archivePathKey(sanitizeArchivePath(source.path, { directory: false }))));
  let total = current.reduce((sum, source) => sum + source.file.size, 0);
  for (const file of files) {
    const path = sanitizeArchivePath(file.webkitRelativePath || file.name, { directory: false });
    const key = archivePathKey(path);
    if (names.has(key)) {
      throw new VaultError("unsafe-archive", `Duplicate archive path: ${path}`);
    }
    names.add(key);
    total += file.size;
    assertByteLimit(total, MAX_HIDDEN_FILE_BYTES, "Combined hidden files");
    next.push({ file, path });
  }
  return next;
}
