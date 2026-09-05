import { Deflate, deflateSync, Inflate, Zip, ZipPassThrough, type ZipInputFile } from "fflate";
import { VaultError } from "./errors";
import { blobChunks, type ScratchFile, type ScratchSpace } from "./disk-storage";
import {
  assertByteLimit, MAX_ARCHIVE_ENTRIES, MAX_HIDDEN_FILE_BYTES, MAX_STREAM_ZIP_BYTES,
  MAX_COMPRESSION_RATIO, COMPRESSION_RATIO_CHECK_THRESHOLD, STREAM_CHUNK_BYTES,
} from "./limits";
import { sanitizeArchivePath } from "./path-policy";
import { reportProgress, type VaultProgressCallback, type VaultProgressStage } from "./progress";
import { archivePathRegistry, type BrowserFileSource } from "./zip";
import { readZipMetadata, updateZipCrc32, type ZipMetadataEntry } from "./zip-metadata";

/** Reports at most 10 updates/s plus explicit start/end boundaries. */
export function byteProgress(callback: VaultProgressCallback | undefined, stage: VaultProgressStage, total: number) {
  let last = performance.now();
  reportProgress(callback, stage, "started", total);
  return (bytes: number, done = false) => {
    if (done) reportProgress(callback, stage, "completed", total);
    else if (performance.now() - last >= 100) {
      callback?.({ stage, processedBytes: Math.min(bytes, total), totalBytes: total });
      last = performance.now();
    }
  };
}

export function validateLargeSources(sources: readonly BrowserFileSource[]) {
  if (!sources.length) throw new VaultError("operation-failed", "Select at least one hidden file.");
  if (sources.length > MAX_ARCHIVE_ENTRIES) throw new VaultError("size-limit-exceeded", "The archive contains too many entries.");
  const register = archivePathRegistry();
  let total = 0;
  const files = sources.map(({ file, path }) => {
    const name = sanitizeArchivePath(path, { directory: false });
    register(name, false);
    assertByteLimit(file.size, MAX_HIDDEN_FILE_BYTES, "Hidden file");
    total += file.size;
    return { file, name };
  });
  assertByteLimit(total, MAX_HIDDEN_FILE_BYTES, "Combined hidden files");
  return { files, total };
}

function zipWriter(output: ScratchFile) {
  let finished = false;
  const zip = new Zip((error, data, final) => {
    if (error) throw error;
    for (let offset = 0; offset < data.length; offset += STREAM_CHUNK_BYTES) {
      output.write(data.subarray(offset, offset + STREAM_CHUNK_BYTES));
    }
    finished = final;
  });
  return { zip, finish() { zip.end(); if (!finished) throw new Error("ZIP did not finish"); } };
}

export async function createDiskZip(space: ScratchSpace, sources: readonly BrowserFileSource[], progress?: VaultProgressCallback) {
  const { files, total } = validateLargeSources(sources);
  const output = await space.create(MAX_STREAM_ZIP_BYTES);
  const writer = zipWriter(output);
  const update = byteProgress(progress, "compressing", total);
  let processed = 0;
  try {
    // Sequential entries + synchronous writes impose backpressure: fflate
    // never buffers later entries waiting for an earlier one to finish.
    for (const { file, name } of files) {
      // Zip.add retains a shallow copy of the entry until the directory is
      // emitted. Passing ZipDeflate itself would also retain every completed
      // compressor's buffers. Keep only metadata in the retained entry; the
      // separate compressor is unreachable when this iteration finishes.
      let compressed = file.size <= 8 * 1024 * 1024;
      if (compressed && file.size > 256 * 1024) {
        // A small, cheap probe avoids wasting CPU on already-compressed media
        // or random data. It is an optimization, never a security decision.
        const sample = new Uint8Array(await file.slice(0, 65536).arrayBuffer());
        try { compressed = deflateSync(sample, { level: 1 }).length < sample.length * 0.98; }
        finally { sample.fill(0); }
      }
      const entry: ZipInputFile = { filename: name, compression: compressed ? 8 : 0, size: 0, crc: 0 };
      writer.zip.add(entry);
      const deflate = compressed ? new Deflate({ level: 6 }, (bytes, final) => entry.ondata!(null, bytes, final)) : null;
      for await (const bytes of blobChunks(file)) {
        entry.size += bytes.length;
        entry.crc = updateZipCrc32(entry.crc, bytes);
        if (deflate) deflate.push(bytes, false);
        else entry.ondata!(null, bytes, false);
        processed += bytes.length;
        update(processed);
      }
      if (deflate) deflate.push(new Uint8Array(0), true);
      else entry.ondata!(null, new Uint8Array(0), true);
    }
    writer.finish();
    update(total, true);
    return output;
  } catch (error) {
    writer.zip.terminate();
    await output.remove();
    throw error;
  }
}

export function readDiskZipMetadata(file: ScratchFile) {
  const register = archivePathRegistry();
  return readZipMetadata(file, { archiveBytes: MAX_STREAM_ZIP_BYTES, expandedBytes: MAX_HIDDEN_FILE_BYTES }).map((info) => {
    const name = sanitizeArchivePath(info.name, { directory: info.name.endsWith("/") });
    register(name, name.endsWith("/"));
    if (info.originalSize > COMPRESSION_RATIO_CHECK_THRESHOLD && info.originalSize / Math.max(1, info.compressedSize) > MAX_COMPRESSION_RATIO) {
      throw new VaultError("unsafe-archive", "The archive has a suspicious compression ratio.");
    }
    return { ...info, name };
  });
}

/** Verify CRC/actual length while extracting only a requested entry. */
export async function streamZipEntry(zip: Blob, info: ZipMetadataEntry, sink: (bytes: Uint8Array) => void, tick?: (bytes: number) => void) {
  let size = 0;
  let crc = 0;
  const consume = (bytes: Uint8Array) => {
    if (size + bytes.length > info.originalSize) throw new VaultError("corrupt-archive", "ZIP entry expands beyond its declared size.");
    size += bytes.length;
    crc = updateZipCrc32(crc, bytes);
    for (let offset = 0; offset < bytes.length; offset += STREAM_CHUNK_BYTES) {
      sink(bytes.subarray(offset, offset + STREAM_CHUNK_BYTES));
    }
    tick?.(size);
  };
  try {
    const payload = zip.slice(info.dataOffset, info.dataOffset + info.compressedSize);
    if (info.compression === 0) {
      for await (const bytes of blobChunks(payload)) consume(bytes);
    } else {
      const inflater = new Inflate((bytes) => consume(bytes));
      // DEFLATE's maximum expansion per compressed byte is ~1032x. A 4 KiB
      // input bounds even a lying ZIP bomb to a few MiB per callback; never
      // feed a payload-sized input to fflate's growing streaming output.
      // Read disk at 1 MiB granularity, then feed bounded views into Inflate.
      // Tiny per-push bounds must not become hundreds of thousands of disk IOs.
      for await (const bytes of blobChunks(payload)) {
        for (let offset = 0; offset < bytes.length; offset += 4096) {
          inflater.push(bytes.subarray(offset, offset + 4096), false);
        }
      }
      inflater.push(new Uint8Array(0), true);
    }
    if (size !== info.originalSize || crc !== info.crc32) {
      throw new VaultError("corrupt-archive", "ZIP entry size or checksum verification failed.");
    }
  } catch (error) {
    if (error instanceof VaultError || error instanceof DOMException) throw error;
    throw new VaultError("corrupt-archive", "The selected ZIP entry is damaged.", { cause: error });
  }
}

export async function exportDiskEntries(space: ScratchSpace, zip: Blob, entries: ZipMetadataEntry[], progress?: VaultProgressCallback) {
  const single = entries.length === 1 && !entries[0].name.endsWith("/");
  const output = await space.create(single ? MAX_HIDDEN_FILE_BYTES : MAX_STREAM_ZIP_BYTES);
  const writer = single ? null : zipWriter(output);
  const total = entries.reduce((sum, entry) => sum + entry.originalSize, 0);
  const update = byteProgress(progress, "exporting", total);
  let completed = 0;
  try {
    for (const info of entries) {
      const entry = writer ? new ZipPassThrough(info.name) : null;
      if (entry) writer!.zip.add(entry);
      await streamZipEntry(zip, info, (bytes) => entry ? entry.push(bytes, false) : output.write(bytes), (bytes) => update(completed + bytes));
      entry?.push(new Uint8Array(0), true);
      completed += info.originalSize;
    }
    writer?.finish();
    update(total, true);
    return output;
  } catch (error) {
    writer?.zip.terminate();
    await output.remove();
    throw error;
  }
}

export async function copyBlobToDisk(blob: Blob, output: ScratchFile, tick?: (bytes: number) => void) {
  let processed = 0;
  for await (const bytes of blobChunks(blob, STREAM_CHUNK_BYTES)) {
    output.write(bytes);
    processed += bytes.length;
    tick?.(processed);
  }
}
