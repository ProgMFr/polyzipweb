import { concatBytes, safeBigIntToNumber } from "./bytes";
import {
  authenticateEncryptedPayload,
  decryptAes256Cbc,
  deriveVaultKeys,
  encryptAes256Cbc,
  hmacSha256,
  randomBytes,
  sha256,
  verifyUnencryptedPayload,
} from "./crypto";
import { VaultError } from "./errors";
import {
  DEFAULT_KDF_ITERATIONS,
  VAULT_V2_FOOTER_SIZE,
  encodeVaultV2Footer,
  encodeVaultV2Metadata,
  footerToSafeNumbers,
  parseVaultV2Footer,
  type VaultV2Footer,
} from "./footer";
import { MAX_IN_MEMORY_BYTES, assertWithinMemoryLimit } from "./limits";
import { reportProgress, type VaultProgressCallback, type VaultProgressStage } from "./progress";
export type { VaultProgress, VaultProgressCallback, VaultProgressStage } from "./progress";
import {
  createZipArchive,
  extractSelectedEntries,
  isStandardZipSignature,
  openVaultEntry,
  readZipArchive,
  type BrowserFileSource,
  type VaultArchiveEntry,
} from "./zip";

export { MAX_IN_MEMORY_BYTES } from "./limits";
export { VaultError, type VaultErrorCode } from "./errors";
export type { BrowserFileSource, VaultArchiveEntry } from "./zip";

export type VaultFormat = "clean" | "standardZip" | "v2";

export interface VaultAnalysis {
  fileName: string;
  fileSize: number;
  format: VaultFormat;
  encrypted: boolean;
  payloadOffset: number;
  payloadLength: number;
  plainZipLength: number;
  kdfIterations: number;
  withinMemoryLimit: boolean;
  /** Worker-selected engine capability; legacy callers may omit this. */
  withinProcessingLimit?: boolean;
}

export interface CreateVaultOptions {
  cover: File;
  sources: readonly BrowserFileSource[];
  password?: string | null;
  onProgress?: VaultProgressCallback;
}

export interface CreateVaultResult {
  blob: Blob;
  fileName: string;
  analysis: VaultAnalysis;
}

export interface OpenVaultOptions {
  file: File;
  password?: string | null;
  onProgress?: VaultProgressCallback;
}

export interface OpenVaultResult {
  analysis: VaultAnalysis;
  zipBytes: Uint8Array<ArrayBuffer>;
  entries: VaultArchiveEntry[];
}

function report(
  callback: VaultProgressCallback | undefined,
  stage: VaultProgressStage,
  processedBytes: number,
  totalBytes: number,
) {
  callback?.({ stage, processedBytes, totalBytes });
}

async function readBlob(blob: Blob, label: string) {
  assertWithinMemoryLimit(blob.size, label);
  return new Uint8Array(await blob.arrayBuffer());
}

function baseAnalysis(file: File): VaultAnalysis {
  return {
    fileName: file.name,
    fileSize: file.size,
    format: "clean",
    encrypted: false,
    payloadOffset: 0,
    payloadLength: 0,
    plainZipLength: 0,
    kdfIterations: 0,
    withinMemoryLimit: file.size <= MAX_IN_MEMORY_BYTES,
  };
}

function analysisFromFooter(fileName: string, fileSize: number, footer: VaultV2Footer): VaultAnalysis {
  const lengths = footerToSafeNumbers(footer);
  return {
    fileName,
    fileSize,
    format: "v2",
    encrypted: footer.encrypted,
    ...lengths,
    kdfIterations: footer.kdfIterations,
    withinMemoryLimit:
      fileSize <= MAX_IN_MEMORY_BYTES && lengths.plainZipLength <= MAX_IN_MEMORY_BYTES,
  };
}

async function readFooter(file: File) {
  if (file.size < VAULT_V2_FOOTER_SIZE) return null;
  const tail = new Uint8Array(
    await file.slice(file.size - VAULT_V2_FOOTER_SIZE, file.size).arrayBuffer(),
  );
  return parseVaultV2Footer(tail, file.size);
}

export async function analyzeVault(file: File): Promise<VaultAnalysis> {
  const footer = await readFooter(file);
  if (footer) return analysisFromFooter(file.name, file.size, footer);

  const analysis = baseAnalysis(file);
  if (file.size >= 4) {
    const header = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (isStandardZipSignature(header)) {
      return {
        ...analysis,
        format: "standardZip",
        payloadLength: file.size,
        plainZipLength: file.size,
      };
    }
  }
  return analysis;
}

function outputName(coverName: string) {
  const dot = coverName.lastIndexOf(".");
  const extension = dot > 0 ? coverName.slice(dot) : ".polyzip";
  return `polyzip_${Date.now()}${extension}`;
}

export async function createVault({
  cover,
  sources,
  password,
  onProgress,
}: CreateVaultOptions): Promise<CreateVaultResult> {
  let rawInputBytes = cover.size;
  for (const source of sources) rawInputBytes += source.file.size;
  assertWithinMemoryLimit(rawInputBytes, "Combined cover and hidden files");

  report(onProgress, "reading", 0, rawInputBytes);
  const coverBytes = await readBlob(cover, "Cover file");
  report(onProgress, "reading", cover.size, rawInputBytes);
  const zipBytes = await createZipArchive(sources, (next) => {
    onProgress?.(next.stage === "reading"
      ? { ...next, processedBytes: next.processedBytes + cover.size, totalBytes: rawInputBytes }
      : next);
  });

  const encrypted = Boolean(password);
  const salt = encrypted ? randomBytes(16) : new Uint8Array(16);
  const iv = encrypted ? randomBytes(16) : new Uint8Array(16);
  const payloadOffset = BigInt(coverBytes.byteLength);
  let payload: Uint8Array<ArrayBuffer>;
  let tag: Uint8Array<ArrayBuffer>;

  if (encrypted) {
    reportProgress(onProgress, "deriving-key", "started");
    const keys = await deriveVaultKeys(password!, salt, DEFAULT_KDF_ITERATIONS);
    try {
      reportProgress(onProgress, "deriving-key", "completed");
      reportProgress(onProgress, "encrypting", "started", zipBytes.byteLength);
      payload = await encryptAes256Cbc(zipBytes, keys.encryption, iv);
      reportProgress(onProgress, "encrypting", "completed", zipBytes.byteLength);
      assertWithinMemoryLimit(payload.byteLength, "Encrypted ZIP payload");
      const unsignedFooter: VaultV2Footer = {
        version: 2,
        encrypted: true,
        payloadOffset,
        payloadLength: BigInt(payload.byteLength),
        plainZipLength: BigInt(zipBytes.byteLength),
        kdfIterations: DEFAULT_KDF_ITERATIONS,
        salt,
        iv,
        tag: new Uint8Array(32),
      };
      reportProgress(onProgress, "signing", "started", payload.byteLength);
      tag = await hmacSha256(
        keys.authentication,
        concatBytes(encodeVaultV2Metadata(unsignedFooter), payload),
      );
      reportProgress(onProgress, "signing", "completed", payload.byteLength);
    } finally {
      keys.destroy();
    }
  } else {
    payload = zipBytes;
    reportProgress(onProgress, "signing", "started", payload.byteLength);
    tag = await sha256(payload);
    reportProgress(onProgress, "signing", "completed", payload.byteLength);
  }

  const footer: VaultV2Footer = {
    version: 2,
    encrypted,
    payloadOffset,
    payloadLength: BigInt(payload.byteLength),
    plainZipLength: BigInt(zipBytes.byteLength),
    kdfIterations: encrypted ? DEFAULT_KDF_ITERATIONS : 0,
    salt,
    iv,
    tag,
  };
  const footerBytes = encodeVaultV2Footer(footer);
  const finalSize = coverBytes.byteLength + payload.byteLength + footerBytes.byteLength;
  assertWithinMemoryLimit(finalSize, "Generated PolyZip vault");
  const fileName = outputName(cover.name);
  reportProgress(onProgress, "assembling", "started", finalSize);
  const blob = new Blob([coverBytes, payload, footerBytes], {
    type: cover.type || "application/octet-stream",
  });
  const analysis = analysisFromFooter(fileName, finalSize, footer);
  reportProgress(onProgress, "assembling", "completed", finalSize);
  report(onProgress, "completed", finalSize, finalSize);
  return { blob, fileName, analysis };
}

export async function openVault({
  file,
  password,
  onProgress,
}: OpenVaultOptions): Promise<OpenVaultResult> {
  assertWithinMemoryLimit(file.size, "Selected vault");
  reportProgress(onProgress, "analyzing", "started");
  const analysis = await analyzeVault(file);
  reportProgress(onProgress, "analyzing", "completed");

  if (analysis.format === "clean") {
    throw new VaultError("clean-file", "No PolyZip vault or ZIP archive was found.");
  }

  if (analysis.format === "standardZip") {
    reportProgress(onProgress, "reading", "started", file.size);
    const zipBytes = await readBlob(file, "Standard ZIP archive");
    reportProgress(onProgress, "reading", "completed", file.size);
    reportProgress(onProgress, "opening-archive", "started", zipBytes.byteLength);
    const entries = readZipArchive(zipBytes);
    reportProgress(onProgress, "opening-archive", "completed", zipBytes.byteLength);
    report(onProgress, "completed", zipBytes.byteLength, zipBytes.byteLength);
    return { analysis, zipBytes, entries };
  }

  const footer = await readFooter(file);
  if (!footer) throw new VaultError("invalid-format", "The V2 footer is missing.");
  const payloadOffset = safeBigIntToNumber(footer.payloadOffset, "Payload offset");
  const payloadLength = safeBigIntToNumber(footer.payloadLength, "Payload length");
  const plainZipLength = safeBigIntToNumber(footer.plainZipLength, "Plain ZIP length");
  assertWithinMemoryLimit(payloadLength, "Stored vault payload");
  assertWithinMemoryLimit(plainZipLength, "Plain ZIP payload");
  reportProgress(onProgress, "reading", "started", payloadLength);
  const payload = await readBlob(
    file.slice(payloadOffset, payloadOffset + payloadLength),
    "Stored vault payload",
  );
  reportProgress(onProgress, "reading", "completed", payloadLength);

  let zipBytes: Uint8Array<ArrayBuffer>;
  if (footer.encrypted) {
    if (!password) throw new VaultError("invalid-password", "A password is required.");
    reportProgress(onProgress, "deriving-key", "started");
    const keys = await deriveVaultKeys(password, footer.salt, footer.kdfIterations);
    try {
      reportProgress(onProgress, "deriving-key", "completed");
      report(onProgress, "authenticating", 0, payload.byteLength);
      const authenticated = await authenticateEncryptedPayload(
        encodeVaultV2Metadata(footer),
        payload,
        footer.tag,
        keys.authentication,
      );
      if (!authenticated) {
        throw new VaultError("invalid-password", "Incorrect password or damaged vault.");
      }
      report(onProgress, "authenticating", payload.byteLength, payload.byteLength);
      report(onProgress, "decrypting", 0, payload.byteLength);
      zipBytes = await decryptAes256Cbc(payload, keys.encryption, footer.iv);
      report(onProgress, "decrypting", payload.byteLength, payload.byteLength);
    } finally {
      keys.destroy();
    }
  } else {
    report(onProgress, "authenticating", 0, payload.byteLength);
    if (!(await verifyUnencryptedPayload(payload, footer))) {
      throw new VaultError("corrupt-archive", "Vault integrity check failed.");
    }
    zipBytes = Uint8Array.from(payload);
    report(onProgress, "authenticating", payload.byteLength, payload.byteLength);
  }

  if (zipBytes.byteLength !== plainZipLength) {
    throw new VaultError("corrupt-archive", "The decrypted ZIP length does not match the footer.");
  }
  reportProgress(onProgress, "opening-archive", "started", zipBytes.byteLength);
  const entries = readZipArchive(zipBytes);
  reportProgress(onProgress, "opening-archive", "completed", zipBytes.byteLength);
  report(onProgress, "completed", zipBytes.byteLength, zipBytes.byteLength);
  return { analysis, zipBytes, entries };
}

export const extractSelected = extractSelectedEntries;
export { extractSelectedEntries, openVaultEntry };
