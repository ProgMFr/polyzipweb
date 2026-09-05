import { zipSync, type Zippable } from "fflate";

import { hideText, revealText } from "../lib/text-vault";
import { MAX_TEXT_CARRIER_CHARACTERS, MAX_TEXT_MESSAGE_BYTES } from "../lib/text-vault/limits";
import {
  MAX_RASTER_PREVIEW_BYTES,
  MAX_TEXT_PREVIEW_BYTES,
  OPERATION_PROTOCOL_VERSION,
  type DownloadSelectedOptions,
  type OperationDownload,
  type OperationName,
  type OperationPreview,
  type OperationRequest,
  type OperationRequestFor,
  type OperationResponse,
  type OperationResultMessage,
  type OperationResults,
  type PreviewOptions,
} from "../lib/operations/protocol";
import {
  analyzeVault,
  createVault,
  extractSelectedEntries,
  openVault,
  type OpenVaultResult,
  type VaultProgress,
  type VaultProgressCallback,
} from "../lib/vault/browser-vault";
import { VaultError } from "../lib/vault/errors";
import { MAX_ARCHIVE_ENTRIES, MAX_IN_MEMORY_BYTES, assertWithinMemoryLimit } from "../lib/vault/limits";
import { createDiskStorage, type ScratchSpace } from "../lib/vault/disk-storage";
import { DiskVaultEngine, largeAnalysis } from "../lib/vault/disk-vault";
import { diskStorageAvailable, validStorageId } from "../lib/vault/temp-storage";
import { sanitizeArchivePath } from "../lib/vault/path-policy";
import { reportProgress } from "../lib/vault/progress";

export type PublishOperationResponse = (
  response: OperationResponse,
  transfer?: Transferable[],
) => void;

interface OpenedSession {
  id: string;
  vault: OpenVaultResult;
}

const STORE_ONLY_THRESHOLD_BYTES = 8 * 1024 * 1024;

function destroyVault(vault: OpenVaultResult) {
  for (const entry of vault.entries) entry.data?.fill(0);
  vault.zipBytes.fill(0);
}

function zipFileName(requested: string | undefined, fallback: string) {
  const candidate = (requested ?? fallback).replaceAll("\\", "/").split("/").pop() || fallback;
  // This name is only a suggested browser download; archive paths are validated
  // independently by the domain engine.
  const cleaned = candidate.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "_");
  return cleaned.toLowerCase().endsWith(".zip") ? cleaned : `${cleaned}.zip`;
}

function archiveFileName(fileName: string) {
  const dot = fileName.lastIndexOf(".");
  return zipFileName(`${dot > 0 ? fileName.slice(0, dot) : fileName}.zip`, "polyzip.zip");
}

function downloadSelected(
  vault: OpenVaultResult,
  options: DownloadSelectedOptions,
  onProgress: VaultProgressCallback,
): OperationDownload {
  if (options.names.length === 0) {
    throw new VaultError("file-not-found", "Select at least one archive entry to download.");
  }
  if (options.names.length > MAX_ARCHIVE_ENTRIES) {
    throw new VaultError("size-limit-exceeded", "Too many archive entries were selected.");
  }
  const entries = extractSelectedEntries(vault.entries, options.names);
  if (entries.length === 0) {
    throw new VaultError("file-not-found", "The selected archive entries were not found.");
  }
  let totalBytes = 0;
  for (const entry of entries) totalBytes += entry.size;
  assertWithinMemoryLimit(totalBytes, "Selected archive entries");

  if (entries.length === 1 && !entries[0].isDirectory) {
    const entry = entries[0];
    // Blob snapshots the bytes. It does not expose or detach retained entry data.
    reportProgress(onProgress, "exporting", "started", totalBytes);
    const blob = new Blob([entry.data!], { type: "application/octet-stream" });
    reportProgress(onProgress, "exporting", "completed", totalBytes);
    onProgress({ stage: "completed", processedBytes: totalBytes, totalBytes });
    return { blob, fileName: entry.name.split("/").pop()! };
  }

  onProgress({ stage: "compressing", processedBytes: 0, totalBytes });
  const files = Object.create(null) as Zippable;
  for (const entry of entries) {
    const bytes = entry.data ?? new Uint8Array(0);
    // Same policy as createZipArchive; selected-download must not turn a stored
    // large file into an expensive compression job on a later workflow step.
    files[entry.name] =
      bytes.byteLength > STORE_ONLY_THRESHOLD_BYTES || entry.isDirectory
        ? [bytes, { level: 0 }]
        : bytes;
  }
  const zip = zipSync(files, { level: 6 });
  assertWithinMemoryLimit(zip.byteLength, "Selected-files ZIP archive");
  reportProgress(onProgress, "compressing", "completed", totalBytes);
  onProgress({ stage: "completed", processedBytes: totalBytes, totalBytes });
  return {
    blob: new Blob([zip], { type: "application/zip" }),
    fileName: zipFileName(options.fileName, "polyzip_selected.zip"),
  };
}

function isContinuationByte(value: number) {
  return (value & 0xc0) === 0x80;
}

function previewEntry(vault: OpenVaultResult, options: PreviewOptions): OperationPreview {
  const name = sanitizeArchivePath(options.name, { directory: false });
  const entry = vault.entries.find((candidate) => !candidate.isDirectory && candidate.name === name);
  if (!entry?.data) throw new VaultError("file-not-found", "The archive entry was not found.");

  const raster = options.kind === "raster";
  const limit = raster ? MAX_RASTER_PREVIEW_BYTES : MAX_TEXT_PREVIEW_BYTES;
  const maxBytes = options.maxBytes ?? limit;
  let offset = options.offset ?? 0;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > entry.size) {
    throw new VaultError("invalid-format", "The preview offset is outside the archive entry.");
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes > limit) {
    throw new VaultError("size-limit-exceeded", `This preview is limited to ${limit / 1024} KiB.`);
  }
  if (raster && (offset !== 0 || entry.size > maxBytes)) {
    throw new VaultError("size-limit-exceeded", "Raster preview requires a complete image no larger than 8 MiB.");
  }

  // Text callers follow nextOffset. Keep UTF-8 continuations together where
  // possible without decoding or mounting the complete text file.
  if (!raster && offset > 0) {
    for (let skipped = 0; skipped < 3 && offset < entry.size && isContinuationByte(entry.data[offset]); skipped += 1) {
      offset += 1;
    }
  }
  let end = Math.min(entry.size, offset + maxBytes);
  if (!raster && end < entry.size) {
    let boundary = end;
    for (let skipped = 0; skipped < 3 && boundary > offset && isContinuationByte(entry.data[boundary]); skipped += 1) {
      boundary -= 1;
    }
    if (boundary === offset) {
      throw new VaultError("size-limit-exceeded", "The preview page is too small for a text character.");
    }
    end = boundary;
  }

  return {
    bytes: entry.data.slice(offset, end),
    offset,
    totalBytes: entry.size,
    truncated: offset > 0 || end < entry.size,
    nextOffset: end < entry.size ? end : null,
  };
}

/**
 * Domain modules are imported exclusively in this Worker graph. OPFS-capable
 * browsers use bounded chunk processing/lazy extraction. The 64 MiB fallback
 * remains whole-buffer; only metadata reaches UI in either engine.
 * This dispatcher is separate from the Worker entry for real-domain tests.
 */
export function createOperationDispatcher(publish: PublishOperationResponse, options: {
  storageFactory?: () => Promise<ScratchSpace>;
} = {}) {
  let opened: OpenedSession | null = null;
  let activeId: string | null = null;
  let generation = 0;
  let disposed = false;
  let disk: Promise<DiskVaultEngine> | null = null;
  let diskSessionId: string | null = null;
  const supportsDisk = () => Boolean(options.storageFactory) || diskStorageAvailable();
  const diskEngine = (request: OperationRequest) => {
    if (!disk) {
      const id = request.storageSessionId;
      if (!options.storageFactory && (!id || !validStorageId(id))) {
        throw new VaultError("operation-failed", "Invalid temporary storage session.");
      }
      disk = (options.storageFactory ? options.storageFactory() : createDiskStorage(id!))
        .then((space) => new DiskVaultEngine(space))
        .catch((error) => { disk = null; throw error; });
    }
    return disk;
  };
  const requireDiskSession = (id: string) => {
    if (!disk || diskSessionId !== id) throw new VaultError("operation-failed", "Reopen the archive to continue.");
    return disk;
  };

  function clearSession() {
    if (opened) destroyVault(opened.vault);
    opened = null;
  }

  function requireSession(sessionId: string) {
    if (!opened || opened.id !== sessionId) {
      throw new VaultError(
        "operation-failed",
        "The archive session is no longer available. Reopen the archive to continue.",
      );
    }
    return opened.vault;
  }

  async function dispatch(request: OperationRequest) {
    if (disposed) return;
    if (activeId !== null) {
      publish({
        version: OPERATION_PROTOCOL_VERSION,
        type: "error",
        operationId: request.operationId,
        operation: request.operation,
        error: { code: "operation-failed", message: "Another local operation is already running." },
      });
      return;
    }
    activeId = request.operationId;
    const currentGeneration = generation;
    const isCurrent = () => !disposed && generation === currentGeneration && activeId === request.operationId;
    const onProgress = (progress: VaultProgress) => {
      if (!isCurrent()) return;
      publish({
        version: OPERATION_PROTOCOL_VERSION,
        type: "progress",
        operationId: request.operationId,
        operation: request.operation,
        progress,
      });
    };
    const complete = <K extends OperationName>(
      source: OperationRequestFor<K>,
      result: OperationResults[K],
      transfer?: Transferable[],
    ) => {
      if (!isCurrent()) return;
      publish({
        version: OPERATION_PROTOCOL_VERSION,
        type: "result",
        operationId: source.operationId,
        operation: source.operation,
        result,
      } as OperationResultMessage, transfer);
    };

    try {
      switch (request.operation) {
        case "create": {
          const input = request.payload.cover.size + request.payload.sources.reduce((sum, source) => sum + source.file.size, 0);
          if (!supportsDisk() && input > MAX_IN_MEMORY_BYTES) {
            throw new VaultError("size-limit-exceeded", "Large files need temporary browser storage (OPFS). Use a supported browser over HTTPS or localhost with storage enabled. This browser is limited to 64 MiB.");
          }
          const result = supportsDisk()
            ? await (await diskEngine(request)).create({ ...request.payload, onProgress })
            : await createVault({ ...request.payload, onProgress });
          complete(request, result);
          break;
        }
        case "analyze": {
          const file = request.payload.file;
          reportProgress(onProgress, "analyzing", "started");
          const analysis = await analyzeVault(file);
          const result = supportsDisk() ? largeAnalysis(analysis) : analysis;
          reportProgress(onProgress, "analyzing", "completed");
          // Analysis reads only header/footer, not the complete source.
          onProgress({ stage: "completed", processedBytes: 0, totalBytes: 0 });
          complete(request, result);
          break;
        }
        case "open": {
          clearSession();
          diskSessionId = null;
          if (supportsDisk()) {
            const result = await (await diskEngine(request)).open({ ...request.payload, onProgress });
            if (!isCurrent()) break;
            diskSessionId = `${request.operationId}:archive`;
            complete(request, { ...result, sessionId: diskSessionId });
            break;
          }
          if (request.payload.file.size > MAX_IN_MEMORY_BYTES) {
            throw new VaultError("size-limit-exceeded", "Large files need temporary browser storage (OPFS). Enable browser storage and use HTTPS or localhost; this browser is limited to 64 MiB.");
          }
          const vault = await openVault({ ...request.payload, onProgress });
          if (!isCurrent()) {
            destroyVault(vault);
            break;
          }
          const sessionId = `${request.operationId}:archive`;
          opened = { id: sessionId, vault };
          complete(request, {
            sessionId,
            analysis: vault.analysis,
            entries: vault.entries.map(({ name, size, compressedSize, isDirectory }) => ({
              name, size, compressedSize, isDirectory,
            })),
          });
          break;
        }
        case "downloadSelected": {
          if (diskSessionId) {
            complete(request, await (await requireDiskSession(request.payload.sessionId)).downloadSelected(request.payload, onProgress));
            break;
          }
          const vault = requireSession(request.payload.sessionId);
          complete(request, downloadSelected(vault, request.payload, onProgress));
          break;
        }
        case "preview": {
          if (diskSessionId) {
            const result = await (await requireDiskSession(request.payload.sessionId)).preview(request.payload, onProgress);
            complete(request, result, [result.bytes.buffer]);
            break;
          }
          const vault = requireSession(request.payload.sessionId);
          reportProgress(onProgress, "previewing", "started");
          const result = previewEntry(vault, request.payload);
          reportProgress(onProgress, "previewing", "completed", result.bytes.byteLength);
          onProgress({ stage: "completed", processedBytes: result.bytes.byteLength, totalBytes: result.bytes.byteLength });
          // Transfer only the owned slice. Transferring entry.data.buffer would
          // detach the session and break later previews/downloads/export.
          complete(request, result, [result.bytes.buffer]);
          break;
        }
        case "exportZip": {
          if (diskSessionId) {
            complete(request, (await requireDiskSession(request.payload.sessionId)).exportZip(onProgress));
            break;
          }
          const vault = requireSession(request.payload.sessionId);
          const totalBytes = vault.zipBytes.byteLength;
          reportProgress(onProgress, "exporting", "started", totalBytes);
          const blob = new Blob([vault.zipBytes], { type: "application/zip" });
          reportProgress(onProgress, "exporting", "completed", totalBytes);
          onProgress({ stage: "completed", processedBytes: totalBytes, totalBytes });
          complete(request, { blob, fileName: archiveFileName(vault.analysis.fileName) });
          break;
        }
        case "hideText": {
          // UTF-16 length is a cheap lower bound on UTF-8 bytes. Reject obvious
          // oversize input before allocating a progress-only encoded copy;
          // the codec still enforces the exact UTF-8 byte budget.
          if (request.payload.message.length > MAX_TEXT_MESSAGE_BYTES) {
            throw new VaultError("size-limit-exceeded", "The hidden message exceeds the 256 KiB text-vault limit.");
          }
          const totalBytes = new TextEncoder().encode(request.payload.message).byteLength;
          const result = await hideText(request.payload, onProgress);
          onProgress({ stage: "completed", processedBytes: totalBytes, totalBytes });
          complete(request, result);
          break;
        }
        case "revealText": {
          if (request.payload.text.length > MAX_TEXT_CARRIER_CHARACTERS) {
            throw new VaultError("size-limit-exceeded", "The hidden-text carrier is too large.");
          }
          const totalBytes = new TextEncoder().encode(request.payload.text).byteLength;
          const result = await revealText(request.payload, onProgress);
          onProgress({ stage: "completed", processedBytes: totalBytes, totalBytes });
          complete(request, result);
          break;
        }
      }
    } catch (error) {
      if (isCurrent()) {
        // Unexpected exceptions may contain sensitive content in their message
        // or stack. Only deliberate domain errors cross the Worker boundary.
        const known = error instanceof VaultError ? error :
          error instanceof DOMException && error.name === "QuotaExceededError"
            ? new VaultError("size-limit-exceeded", "Temporary browser storage is full. Free disk space, then retry.")
            : error instanceof DOMException && ["SecurityError", "NotAllowedError", "InvalidStateError"].includes(error.name)
              ? new VaultError("operation-failed", "Temporary browser storage is unavailable. Enable site storage and use HTTPS or localhost.") : null;
        publish({
          version: OPERATION_PROTOCOL_VERSION,
          type: "error",
          operationId: request.operationId,
          operation: request.operation,
          error: {
            code: known?.code ?? "operation-failed",
            message: known?.message ?? "The local operation failed.",
          },
        });
      }
    } finally {
      if (isCurrent()) activeId = null;
    }
  }

  return {
    dispatch,
    dispose() {
      disposed = true;
      generation += 1;
      activeId = null;
      clearSession();
      diskSessionId = null;
      if (disk) void disk.then((engine) => engine.dispose()).catch(() => {});
    },
  };
}
