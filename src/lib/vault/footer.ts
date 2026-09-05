import { assertByteLength, ownedBytes, safeBigIntToNumber, UTF8 } from "./bytes";
import { VaultError } from "./errors";

export const VAULT_V2_VERSION = 2;
export const VAULT_V2_FOOTER_SIZE = 112;
export const VAULT_V2_METADATA_SIZE = 64;
export const DEFAULT_KDF_ITERATIONS = 210_000;
export const MIN_KDF_ITERATIONS = 100_000;
export const MAX_KDF_ITERATIONS = 5_000_000;
export const VAULT_V2_MAGIC = UTF8.encode("POLYZIP_V2_END!!");

export interface VaultV2Footer {
  version: 2;
  encrypted: boolean;
  payloadOffset: bigint;
  payloadLength: bigint;
  plainZipLength: bigint;
  kdfIterations: number;
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  tag: Uint8Array<ArrayBuffer>;
}

export interface VaultV2FooterInput extends Omit<VaultV2Footer, "version"> {
  version?: 2;
}

function hasMagic(bytes: Uint8Array) {
  if (bytes.byteLength !== VAULT_V2_FOOTER_SIZE) return false;
  for (let index = 0; index < VAULT_V2_MAGIC.byteLength; index += 1) {
    if (bytes[96 + index] !== VAULT_V2_MAGIC[index]) return false;
  }
  return true;
}

function validateFooterFields(footer: VaultV2FooterInput, fileLength?: bigint) {
  assertByteLength(footer.salt, 16, "PBKDF2 salt");
  assertByteLength(footer.iv, 16, "AES IV");
  assertByteLength(footer.tag, 32, "Authentication tag");
  if (
    footer.payloadOffset < BigInt(0) ||
    footer.payloadLength <= BigInt(0) ||
    footer.plainZipLength <= BigInt(0)
  ) {
    throw new VaultError("invalid-format", "The V2 payload lengths are invalid.");
  }
  if (footer.encrypted) {
    if (footer.payloadLength % BigInt(16) !== BigInt(0)) {
      throw new VaultError("invalid-format", "The encrypted V2 payload is not block aligned.");
    }
    if (
      footer.kdfIterations < MIN_KDF_ITERATIONS ||
      footer.kdfIterations > MAX_KDF_ITERATIONS
    ) {
      throw new VaultError("invalid-format", "The V2 PBKDF2 iteration count is unsafe.");
    }
  } else if (footer.kdfIterations !== 0 || footer.payloadLength !== footer.plainZipLength) {
    throw new VaultError("invalid-format", "The unencrypted V2 metadata is inconsistent.");
  }

  if (fileLength !== undefined) {
    const footerOffset = fileLength - BigInt(VAULT_V2_FOOTER_SIZE);
    const payloadEnd = footer.payloadOffset + footer.payloadLength;
    if (footerOffset < BigInt(0) || payloadEnd !== footerOffset || payloadEnd > fileLength) {
      throw new VaultError("invalid-format", "The V2 payload range is outside the selected file.");
    }
  }
}

export function encodeVaultV2Metadata(footer: VaultV2FooterInput): Uint8Array<ArrayBuffer> {
  validateFooterFields(footer);
  const bytes = new Uint8Array(VAULT_V2_METADATA_SIZE);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, VAULT_V2_VERSION);
  view.setUint8(1, footer.encrypted ? 1 : 0);
  view.setUint16(2, 0, false);
  view.setBigUint64(4, footer.payloadOffset, false);
  view.setBigUint64(12, footer.payloadLength, false);
  view.setBigUint64(20, footer.plainZipLength, false);
  view.setUint32(28, footer.encrypted ? footer.kdfIterations : 0, false);
  bytes.set(footer.salt, 32);
  bytes.set(footer.iv, 48);
  return bytes;
}

export function encodeVaultV2Footer(footer: VaultV2FooterInput): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(VAULT_V2_FOOTER_SIZE);
  bytes.set(encodeVaultV2Metadata(footer), 0);
  bytes.set(footer.tag, 64);
  bytes.set(VAULT_V2_MAGIC, 96);
  return bytes;
}

/** Returns null only when the selected bytes are not a PolyZip V2 footer. */
export function parseVaultV2Footer(
  bytes: Uint8Array,
  fileLength: number | bigint,
): VaultV2Footer | null {
  if (!hasMagic(bytes)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint8(0);
  if (version !== VAULT_V2_VERSION) {
    throw new VaultError("unsupported-version", `PolyZip vault version ${version} is unsupported.`);
  }
  if (view.getUint16(2, false) !== 0) {
    throw new VaultError("invalid-format", "The V2 reserved footer bytes are not zero.");
  }
  const flags = view.getUint8(1);
  if ((flags & ~1) !== 0) {
    throw new VaultError("invalid-format", "The V2 footer contains unknown flags.");
  }
  const footer: VaultV2Footer = {
    version: 2,
    encrypted: (flags & 1) === 1,
    payloadOffset: view.getBigUint64(4, false),
    payloadLength: view.getBigUint64(12, false),
    plainZipLength: view.getBigUint64(20, false),
    kdfIterations: view.getUint32(28, false),
    salt: ownedBytes(bytes.subarray(32, 48)),
    iv: ownedBytes(bytes.subarray(48, 64)),
    tag: ownedBytes(bytes.subarray(64, 96)),
  };
  validateFooterFields(footer, typeof fileLength === "bigint" ? fileLength : BigInt(fileLength));
  return footer;
}

export function footerToSafeNumbers(footer: VaultV2Footer) {
  return {
    payloadOffset: safeBigIntToNumber(footer.payloadOffset, "Payload offset"),
    payloadLength: safeBigIntToNumber(footer.payloadLength, "Payload length"),
    plainZipLength: safeBigIntToNumber(footer.plainZipLength, "Plain ZIP length"),
  };
}
