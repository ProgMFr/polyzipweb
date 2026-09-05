import type { CreateVaultOptions, CreateVaultResult, OpenVaultOptions, VaultAnalysis } from "./browser-vault";
import { analyzeVault } from "./browser-vault";
import type { DownloadSelectedOptions, OperationDownload, OperationPreview, PreviewOptions } from "../operations/protocol";
import { MAX_RASTER_PREVIEW_BYTES, MAX_TEXT_PREVIEW_BYTES } from "../operations/protocol";
import { deriveVaultKeys, randomBytes } from "./crypto";
import { type ScratchFile, type ScratchSpace } from "./disk-storage";
import { byteProgress, copyBlobToDisk, createDiskZip, exportDiskEntries, readDiskZipMetadata, streamZipEntry, validateLargeSources } from "./disk-zip";
import { authenticateDiskPayload, copyAndHashDiskPayload, decryptDiskPayload, encryptDiskPayload } from "./disk-crypto";
import { assertByteLimit, MAX_ARCHIVE_ENTRIES, MAX_COVER_BYTES, MAX_IN_MEMORY_BYTES, MAX_STREAM_ZIP_BYTES, MAX_VAULT_BYTES } from "./limits";
import { DEFAULT_KDF_ITERATIONS, encodeVaultV2Footer, encodeVaultV2Metadata, footerToSafeNumbers, parseVaultV2Footer, VAULT_V2_FOOTER_SIZE, type VaultV2Footer } from "./footer";
import { VaultError } from "./errors";
import { sanitizeArchivePath } from "./path-policy";
import { reportProgress, type VaultProgressCallback } from "./progress";
import type { ZipMetadataEntry } from "./zip-metadata";

interface DiskArchive {
  analysis: VaultAnalysis;
  zip: Blob;
  entries: ZipMetadataEntry[];
  scratch: ScratchFile;
}

export function largeAnalysis(analysis: VaultAnalysis): VaultAnalysis {
  return {
    ...analysis,
    withinProcessingLimit: analysis.fileSize <= MAX_VAULT_BYTES &&
      analysis.plainZipLength <= MAX_STREAM_ZIP_BYTES &&
      analysis.payloadLength <= MAX_STREAM_ZIP_BYTES + 16 &&
      analysis.payloadOffset <= MAX_COVER_BYTES,
  };
}

function completed(progress?: VaultProgressCallback, bytes = 0) {
  progress?.({ stage: "completed", processedBytes: bytes, totalBytes: bytes });
}

/** Worker-only, bounded-memory engine. The storage dependency permits real
 * disk-backed Node verification without pretending Node implements OPFS.
 */
export class DiskVaultEngine {
  private archive: DiskArchive | null = null;
  private output: ScratchFile | null = null;

  constructor(private readonly space: ScratchSpace) {}

  private async clearOutput() {
    if (this.output) await this.output.remove();
    this.output = null;
  }

  async create({ cover, sources, password, onProgress }: CreateVaultOptions): Promise<CreateVaultResult> {
    assertByteLimit(cover.size, MAX_COVER_BYTES, "Cover file");
    const { total } = validateLargeSources(sources);
    await this.clearOutput();
    // ZIP staging + completed vault; allowance includes worst-case headers.
    await this.space.ensureCapacity(total * 2 + cover.size + 64 * 1024 * 1024);
    const zip = await createDiskZip(this.space, sources, onProgress);
    let output: ScratchFile | null = null;
    try {
      output = await this.space.create(MAX_VAULT_BYTES);
      const read = byteProgress(onProgress, "reading", cover.size);
      await copyBlobToDisk(cover, output, read);
      read(cover.size, true);
      const encrypted = Boolean(password);
      const footer: VaultV2Footer = {
        version: 2, encrypted,
        payloadOffset: BigInt(cover.size),
        payloadLength: BigInt(encrypted ? (Math.floor(zip.size / 16) + 1) * 16 : zip.size),
        plainZipLength: BigInt(zip.size),
        kdfIterations: encrypted ? DEFAULT_KDF_ITERATIONS : 0,
        salt: encrypted ? randomBytes(16) : new Uint8Array(16),
        iv: encrypted ? randomBytes(16) : new Uint8Array(16),
        tag: new Uint8Array(32),
      };
      if (encrypted) {
        reportProgress(onProgress, "deriving-key", "started");
        const keys = await deriveVaultKeys(password!, footer.salt, footer.kdfIterations);
        try {
          reportProgress(onProgress, "deriving-key", "completed");
          const update = byteProgress(onProgress, "encrypting", zip.size);
          footer.tag = encryptDiskPayload(zip, output, keys.encryption, keys.authentication, footer.iv, encodeVaultV2Metadata(footer), update);
          update(zip.size, true);
          // HMAC is updated with each ciphertext write, then finalized above.
          reportProgress(onProgress, "signing", "completed", Number(footer.payloadLength));
        } finally { keys.destroy(); }
      } else {
        const update = byteProgress(onProgress, "signing", zip.size);
        footer.tag = copyAndHashDiskPayload(zip, output, update);
        update(zip.size, true);
      }
      reportProgress(onProgress, "assembling", "started", output.size + VAULT_V2_FOOTER_SIZE);
      output.write(encodeVaultV2Footer(footer));
      const dot = cover.name.lastIndexOf(".");
      const fileName = `polyzip_${Date.now()}${dot > 0 ? cover.name.slice(dot) : ".polyzip"}`;
      const blob = (await output.blob()).slice(0, output.size, cover.type || "application/octet-stream");
      this.output = output;
      reportProgress(onProgress, "assembling", "completed", output.size);
      completed(onProgress, output.size);
      return { blob, fileName, analysis: {
        fileName, fileSize: output.size, format: "v2", encrypted,
        ...footerToSafeNumbers(footer), kdfIterations: footer.kdfIterations,
        withinMemoryLimit: output.size <= MAX_IN_MEMORY_BYTES && zip.size <= MAX_IN_MEMORY_BYTES,
        withinProcessingLimit: true,
      } };
    } catch (error) {
      await output?.remove();
      throw error;
    } finally { await zip.remove(); }
  }

  async open({ file, password, onProgress }: OpenVaultOptions) {
    if (this.archive) await this.archive.scratch.remove();
    this.archive = null;
    await this.clearOutput();
    assertByteLimit(file.size, MAX_VAULT_BYTES, "Selected vault");
    reportProgress(onProgress, "analyzing", "started");
    const analysis = largeAnalysis(await analyzeVault(file));
    reportProgress(onProgress, "analyzing", "completed");
    if (analysis.format === "clean") throw new VaultError("clean-file", "No PolyZip vault or ZIP archive was found.");
    if (!analysis.withinProcessingLimit) throw new VaultError("size-limit-exceeded", "The vault exceeds the supported cover or ZIP size limits.");
    let payload: Blob = file;
    let footer: VaultV2Footer | null = null;
    if (analysis.format === "v2") {
      footer = parseVaultV2Footer(new Uint8Array(await file.slice(-VAULT_V2_FOOTER_SIZE).arrayBuffer()), file.size);
      if (!footer) throw new VaultError("invalid-format", "The V2 footer is missing.");
      payload = file.slice(analysis.payloadOffset, analysis.payloadOffset + analysis.payloadLength);
      if (footer.encrypted && analysis.payloadLength !== (Math.floor(analysis.plainZipLength / 16) + 1) * 16) {
        throw new VaultError("invalid-format", "The encrypted vault lengths are inconsistent.");
      }
    }
    await this.space.ensureCapacity(analysis.plainZipLength);
    let zip: ScratchFile | null = null;
    try {
      if (footer?.encrypted) {
        if (!password) throw new VaultError("invalid-password", "A password is required.");
        reportProgress(onProgress, "deriving-key", "started");
        const keys = await deriveVaultKeys(password, footer.salt, footer.kdfIterations);
        try {
          reportProgress(onProgress, "deriving-key", "completed");
          const auth = byteProgress(onProgress, "authenticating", payload.size);
          if (!await authenticateDiskPayload(payload, footer.tag, encodeVaultV2Metadata(footer), keys.authentication, auth)) {
            throw new VaultError("invalid-password", "Incorrect password or damaged vault.");
          }
          auth(payload.size, true);
          // Never create a plaintext scratch file before full authentication.
          zip = await this.space.create(MAX_STREAM_ZIP_BYTES);
          const decrypt = byteProgress(onProgress, "decrypting", payload.size);
          await decryptDiskPayload(payload, zip, keys.encryption, footer.iv, decrypt);
          decrypt(payload.size, true);
        } finally { keys.destroy(); }
      } else {
        if (footer) {
          const auth = byteProgress(onProgress, "authenticating", payload.size);
          if (!await authenticateDiskPayload(payload, footer.tag, undefined, undefined, auth)) throw new VaultError("corrupt-archive", "Vault integrity check failed.");
          auth(payload.size, true);
        }
        zip = await this.space.create(MAX_STREAM_ZIP_BYTES);
        const update = byteProgress(onProgress, "reading", payload.size);
        await copyBlobToDisk(payload, zip, update);
        update(payload.size, true);
      }
      if (zip.size !== analysis.plainZipLength) throw new VaultError("corrupt-archive", "The ZIP length does not match the footer.");
      reportProgress(onProgress, "opening-archive", "started", zip.size);
      const entries = readDiskZipMetadata(zip);
      const blob = await zip.blob();
      this.archive = { analysis, zip: blob, entries, scratch: zip };
      reportProgress(onProgress, "opening-archive", "completed", zip.size);
      completed(onProgress, zip.size);
      return { analysis, entries: entries.map((entry) => ({ name: entry.name, size: entry.originalSize, compressedSize: entry.compressedSize, isDirectory: entry.name.endsWith("/") })) };
    } catch (error) { await zip?.remove(); throw error; }
  }

  private requireArchive() {
    if (!this.archive) throw new VaultError("operation-failed", "Reopen the archive to continue.");
    return this.archive;
  }

  async downloadSelected(options: DownloadSelectedOptions, progress?: VaultProgressCallback): Promise<OperationDownload> {
    const archive = this.requireArchive();
    if (!options.names.length) throw new VaultError("file-not-found", "Select at least one archive entry to download.");
    if (options.names.length > MAX_ARCHIVE_ENTRIES) throw new VaultError("size-limit-exceeded", "Too many selected entries.");
    const names = options.names.map((name) => sanitizeArchivePath(name, { directory: name.endsWith("/") }));
    const entries = archive.entries.filter((entry) => names.some((name) => entry.name === name || (name.endsWith("/") && entry.name.startsWith(name))));
    if (!entries.length) throw new VaultError("file-not-found", "The selected archive entries were not found.");
    await this.clearOutput();
    await this.space.ensureCapacity(entries.reduce((sum, entry) => sum + entry.originalSize, 0) + 32 * 1024 * 1024);
    const output = await exportDiskEntries(this.space, archive.zip, entries, progress);
    try {
      const blob = await output.blob();
      this.output = output;
      const single = entries.length === 1 && !entries[0].name.endsWith("/");
      let fileName = single ? entries[0].name.split("/").pop()! : (options.fileName ?? "polyzip_selected.zip").replaceAll("\\", "/").split("/").pop()!;
      fileName = fileName.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "_") || "polyzip_selected.zip";
      if (!single && !fileName.toLowerCase().endsWith(".zip")) fileName += ".zip";
      completed(progress, output.size);
      return { blob, fileName };
    } catch (error) { await output.remove(); throw error; }
  }

  async preview(options: PreviewOptions, progress?: VaultProgressCallback): Promise<OperationPreview> {
    const archive = this.requireArchive();
    const name = sanitizeArchivePath(options.name, { directory: false });
    const entry = archive.entries.find((entry) => entry.name === name);
    if (!entry || name.endsWith("/")) throw new VaultError("file-not-found", "The archive entry was not found.");
    const raster = options.kind === "raster";
    const limit = raster ? MAX_RASTER_PREVIEW_BYTES : MAX_TEXT_PREVIEW_BYTES;
    const max = options.maxBytes ?? limit;
    let offset = options.offset ?? 0;
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > entry.originalSize) throw new VaultError("invalid-format", "The preview offset is outside the archive entry.");
    if (!Number.isSafeInteger(max) || max <= 0 || max > limit) throw new VaultError("size-limit-exceeded", "The requested preview page is too large or invalid.");
    if (!max || (raster && (offset !== 0 || entry.originalSize > max))) throw new VaultError("size-limit-exceeded", "Raster preview is limited to 8 MiB; text pages to 64 KiB.");
    // Capture only the requested window, but validate CRC/size of the
    // complete selected entry before exposing even a preview of it.
    const start = offset;
    const buffer = new Uint8Array(Math.min(max + 4, entry.originalSize - start));
    let position = 0;
    const update = byteProgress(progress, "previewing", entry.originalSize);
    await streamZipEntry(archive.zip, entry, (bytes) => {
      const from = Math.max(start, position);
      const to = Math.min(start + buffer.length, position + bytes.length);
      if (to > from) buffer.set(bytes.subarray(from - position, to - position), from - start);
      position += bytes.length;
    }, update);
    update(entry.originalSize, true);
    const continuation = (at: number) => (buffer[at - start] & 0xc0) === 0x80;
    if (!raster && offset > 0) for (let n = 0; n < 3 && offset < entry.originalSize && continuation(offset); n++) offset++;
    let end = Math.min(entry.originalSize, offset + max);
    if (!raster && end < entry.originalSize) for (let n = 0; n < 3 && end > offset && continuation(end); n++) end--;
    if (end === offset && offset < entry.originalSize) throw new VaultError("size-limit-exceeded", "The preview page is too small for a text character.");
    const bytes = buffer.slice(offset - start, end - start);
    buffer.fill(0);
    completed(progress, bytes.length);
    return { bytes, offset, totalBytes: entry.originalSize, truncated: offset > 0 || end < entry.originalSize, nextOffset: end < entry.originalSize ? end : null };
  }

  exportZip(progress?: VaultProgressCallback): OperationDownload {
    const archive = this.requireArchive();
    reportProgress(progress, "exporting", "started", archive.zip.size);
    // Preserve the inspected ZIP bytes; no giant Blob reconstruction. V2
    // authentication was verified at open. Raw ZIP export does not inflate
    // every entry to check its CRC (individual extraction/preview does).
    const fileName = `${archive.analysis.fileName.replace(/\.[^.]*$/, "")}.zip`;
    reportProgress(progress, "exporting", "completed", archive.zip.size);
    completed(progress, archive.zip.size);
    return { blob: archive.zip, fileName };
  }

  dispose() { this.archive = null; this.output = null; return this.space.dispose(); }
}
