import { VaultError } from "./errors";

/**
 * Fallback limit for the original whole-buffer engine. Large files must use
 * the disk-backed engine; never raise this to enable large-file processing.
 */
export const MAX_IN_MEMORY_BYTES = 64 * 1024 * 1024;
export const MAX_HIDDEN_FILE_BYTES = 500 * 1024 * 1024;
export const MAX_COVER_BYTES = 64 * 1024 * 1024;
// ZIP headers/names/compression overhead must not subtract from the user's
// 500 MiB content allowance. These are format limits, not RAM allocations.
export const MAX_STREAM_ZIP_BYTES = MAX_HIDDEN_FILE_BYTES + 32 * 1024 * 1024;
export const MAX_VAULT_BYTES = MAX_COVER_BYTES + MAX_STREAM_ZIP_BYTES + 128;
export const STREAM_CHUNK_BYTES = 1024 * 1024;
export const MAX_ARCHIVE_ENTRIES = 10_000;
export const MAX_PREVIEW_BYTES = 8 * 1024 * 1024;
export const MAX_COMPRESSION_RATIO = 500;
export const COMPRESSION_RATIO_CHECK_THRESHOLD = 8 * 1024 * 1024;

export function assertByteLimit(bytes: number, limit: number, label: string) {
  if (!Number.isSafeInteger(bytes) || bytes < 0) {
    throw new VaultError("invalid-format", `${label} has an invalid byte length.`);
  }
  if (bytes > limit) {
    throw new VaultError("size-limit-exceeded", `${label} exceeds the ${limit / 1024 / 1024} MiB limit.`);
  }
}

export function assertWithinMemoryLimit(byteLength: number, label = "Input") {
  if (!Number.isSafeInteger(byteLength) || byteLength < 0) {
    throw new VaultError("invalid-format", `${label} has an invalid byte length.`);
  }
  if (byteLength > MAX_IN_MEMORY_BYTES) {
    throw new VaultError(
      "size-limit-exceeded",
      `${label} is larger than the ${MAX_IN_MEMORY_BYTES / 1024 / 1024} MiB limit for this browser.`,
    );
  }
}
