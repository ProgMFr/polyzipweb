import { inflateSync, zipSync, type Zippable } from "fflate";

import { VaultError } from "./errors";
import {
  COMPRESSION_RATIO_CHECK_THRESHOLD,
  MAX_ARCHIVE_ENTRIES,
  MAX_COMPRESSION_RATIO,
  MAX_IN_MEMORY_BYTES,
  MAX_PREVIEW_BYTES,
  assertWithinMemoryLimit,
} from "./limits";
import { archivePathKey, sanitizeArchivePath } from "./path-policy";
import { readZipMetadata, zipCrc32, type ZipMetadataEntry } from "./zip-metadata";
import { reportProgress, type VaultProgressCallback } from "./progress";

export interface BrowserFileSource {
  file: File;
  path: string;
}

export interface VaultArchiveEntry {
  name: string;
  size: number;
  compressedSize: number;
  isDirectory: boolean;
  data?: Uint8Array<ArrayBuffer>;
}

/** Track portable file-system identities, including implicit parent directories. */
export function archivePathRegistry() {
  const entries = new Set<string>();
  const files = new Set<string>();
  const directories = new Set<string>();

  return (name: string, isDirectory: boolean) => {
    const key = archivePathKey(name).replace(/\/$/, "");
    if (
      entries.has(key) ||
      (isDirectory ? files.has(key) : directories.has(key))
    ) {
      throw new VaultError("unsafe-archive", `Duplicate archive path: ${name}`);
    }

    const segments = key.split("/");
    let parent = "";
    for (const segment of segments.slice(0, -1)) {
      parent = parent ? `${parent}/${segment}` : segment;
      if (files.has(parent)) {
        throw new VaultError("unsafe-archive", `Archive file conflicts with a directory: ${name}`);
      }
      directories.add(parent);
    }

    // Set.add returns the Set itself, so test membership before adding.
    entries.add(key);
    (isDirectory ? directories : files).add(key);
  };
}

function validateSourceSet(sources: readonly BrowserFileSource[]) {
  if (sources.length === 0) {
    throw new VaultError("operation-failed", "Select at least one hidden file.");
  }
  if (sources.length > MAX_ARCHIVE_ENTRIES) {
    throw new VaultError("size-limit-exceeded", "The archive contains too many entries.");
  }
  const registerPath = archivePathRegistry();
  let total = 0;
  return sources.map((source) => {
    const name = sanitizeArchivePath(source.path, { directory: false });
    registerPath(name, false);
    assertWithinMemoryLimit(source.file.size, `File ${source.file.name}`);
    total += source.file.size;
    assertWithinMemoryLimit(total, "Combined hidden files");
    return { source, name };
  });
}

export async function createZipArchive(sources: readonly BrowserFileSource[], onProgress?: VaultProgressCallback) {
  const validated = validateSourceSet(sources);
  const totalBytes = sources.reduce((sum, source) => sum + source.file.size, 0);
  let processedBytes = 0;
  let lastReportedAt = performance.now();
  reportProgress(onProgress, "reading", "started", totalBytes);
  const zippable = Object.create(null) as Zippable;
  for (const { source, name } of validated) {
    const bytes = new Uint8Array(await source.file.arrayBuffer());
    // Match Flutter's bounded-memory policy by storing larger individual files.
    zippable[name] = bytes.byteLength > 8 * 1024 * 1024 ? [bytes, { level: 0 }] : bytes;
    processedBytes += bytes.byteLength;
    // Bound Worker messages for archives containing thousands of tiny files.
    // The final completion is always reported separately below.
    const now = performance.now();
    if (now - lastReportedAt >= 100 && processedBytes < totalBytes) {
      onProgress?.({ stage: "reading", processedBytes, totalBytes });
      lastReportedAt = now;
    }
  }
  reportProgress(onProgress, "reading", "completed", totalBytes);
  try {
    reportProgress(onProgress, "compressing", "started", totalBytes);
    const result = zipSync(zippable, { level: 6 });
    assertWithinMemoryLimit(result.byteLength, "Generated ZIP archive");
    reportProgress(onProgress, "compressing", "completed", totalBytes);
    return result;
  } catch (error) {
    if (error instanceof VaultError) throw error;
    throw new VaultError("operation-failed", "The hidden files could not be compressed.", {
      cause: error,
    });
  }
}

interface ValidatedInfo {
  info: ZipMetadataEntry;
  safeName: string;
  isDirectory: boolean;
}

function inflateEntry(zipBytes: Uint8Array, info: ZipMetadataEntry) {
  const compressed = zipBytes.subarray(info.dataOffset, info.dataOffset + info.compressedSize);
  if (info.compression === 0) {
    if (zipCrc32(compressed) !== info.crc32) {
      throw new VaultError("corrupt-archive", `ZIP checksum mismatch: ${info.name}`);
    }
    return compressed.slice();
  }
  // A sentinel byte makes an understated header detectable: fflate truncates
  // caller-owned buffers instead of growing them. Never use the unbounded API.
  const output = new Uint8Array(info.originalSize + 1);
  try {
    const data = compressed.byteLength === 0 && info.originalSize === 0
      ? output.subarray(0, 0)
      : inflateSync(compressed, { out: output });
    if (data.byteLength !== info.originalSize) {
      throw new VaultError("corrupt-archive", `ZIP entry size does not match its header: ${info.name}`);
    }
    if (zipCrc32(data) !== info.crc32) {
      throw new VaultError("corrupt-archive", `ZIP checksum mismatch: ${info.name}`);
    }
    return data;
  } catch (error) {
    output.fill(0);
    if (error instanceof VaultError) throw error;
    // Stored DEFLATE blocks use TypedArray.set and throw on fixed-buffer
    // overflow; malformed streams also fail here. Neither is valid ZIP data.
    throw new VaultError("corrupt-archive", `The ZIP entry is damaged: ${info.name}`, { cause: error });
  }
}

export function readZipArchive(zipBytes: Uint8Array): VaultArchiveEntry[] {
  assertWithinMemoryLimit(zipBytes.byteLength, "ZIP archive");
  const infos: ValidatedInfo[] = [];
  const registerPath = archivePathRegistry();
  let expandedBytes = 0;

  const validate = (info: ZipMetadataEntry) => {
    if (infos.length >= MAX_ARCHIVE_ENTRIES) {
      throw new VaultError("size-limit-exceeded", "The archive contains too many entries.");
    }
    const isDirectory = info.name.endsWith("/");
    const safeName = sanitizeArchivePath(info.name, { directory: isDirectory });
    registerPath(safeName, isDirectory);
    if (
      !Number.isSafeInteger(info.originalSize) ||
      info.originalSize < 0 ||
      !Number.isSafeInteger(info.compressedSize) ||
      info.compressedSize < 0
    ) {
      throw new VaultError("corrupt-archive", "The archive contains invalid entry sizes.");
    }
    expandedBytes += info.originalSize;
    if (expandedBytes > MAX_IN_MEMORY_BYTES) {
      throw new VaultError(
        "size-limit-exceeded",
        "The expanded archive exceeds the browser MVP memory limit.",
      );
    }
    if (
      info.originalSize > COMPRESSION_RATIO_CHECK_THRESHOLD &&
      info.compressedSize > 0 &&
      info.originalSize / info.compressedSize > MAX_COMPRESSION_RATIO
    ) {
      throw new VaultError("unsafe-archive", "The archive has a suspicious compression ratio.");
    }
    infos.push({ info, safeName, isDirectory });
  };

  try {
    // Validate every header, path, and declared size before inflating any entry.
    readZipMetadata(zipBytes).forEach(validate);
    return infos.map(({ info, safeName, isDirectory }) => {
      const data = inflateEntry(zipBytes, info);
      return {
        name: safeName,
        size: info.originalSize,
        compressedSize: info.compressedSize,
        isDirectory,
        data: isDirectory ? undefined : data,
      };
    });
  } catch (error) {
    if (error instanceof VaultError) throw error;
    throw new VaultError("corrupt-archive", "The ZIP archive could not be opened.", {
      cause: error,
    });
  }
}

export function extractSelectedEntries(
  entries: readonly VaultArchiveEntry[],
  selectedNames: readonly string[],
) {
  const selected = new Set(
    selectedNames.map((name) => sanitizeArchivePath(name, { directory: name.endsWith("/") })),
  );
  const output = entries.filter((entry) => {
    if (selected.has(entry.name)) return true;
    for (const selectedName of selected) {
      if (selectedName.endsWith("/") && entry.name.startsWith(selectedName)) return true;
    }
    return false;
  });
  if (output.some((entry) => !entry.isDirectory && !entry.data)) {
    throw new VaultError("corrupt-archive", "An extracted archive entry has no data.");
  }
  return output;
}

export function openVaultEntry(entries: readonly VaultArchiveEntry[], entryName: string) {
  const safeName = sanitizeArchivePath(entryName, { directory: false });
  const entry = entries.find((candidate) => !candidate.isDirectory && candidate.name === safeName);
  if (!entry?.data) {
    throw new VaultError("file-not-found", "The archive entry was not found.");
  }
  if (entry.data.byteLength > MAX_PREVIEW_BYTES) {
    throw new VaultError("size-limit-exceeded", "Preview is limited to 8 MB.");
  }
  return entry.data;
}

export function isStandardZipSignature(bytes: Uint8Array) {
  if (bytes.byteLength < 4) return false;
  const signature = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true);
  return signature === 0x04034b50 || signature === 0x06054b50 || signature === 0x08074b50;
}
