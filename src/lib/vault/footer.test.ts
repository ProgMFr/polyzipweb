import { describe, expect, it } from "vitest";

import {
  DEFAULT_KDF_ITERATIONS,
  VAULT_V2_FOOTER_SIZE,
  encodeVaultV2Footer,
  footerToSafeNumbers,
  parseVaultV2Footer,
  type VaultV2Footer,
} from "./footer";

function encryptedFooter(overrides: Partial<VaultV2Footer> = {}): VaultV2Footer {
  return {
    version: 2,
    encrypted: true,
    payloadOffset: BigInt(128),
    payloadLength: BigInt(32),
    plainZipLength: BigInt(24),
    kdfIterations: DEFAULT_KDF_ITERATIONS,
    salt: Uint8Array.from({ length: 16 }, (_, index) => index),
    iv: Uint8Array.from({ length: 16 }, (_, index) => 16 + index),
    tag: Uint8Array.from({ length: 32 }, (_, index) => 32 + index),
    ...overrides,
  };
}

describe("PolyZip V2 footer", () => {
  it("encodes and parses the exact 112-byte big-endian layout", () => {
    const footer = encryptedFooter();
    const encoded = encodeVaultV2Footer(footer);
    expect(encoded).toHaveLength(VAULT_V2_FOOTER_SIZE);

    const view = new DataView(encoded.buffer);
    expect(view.getUint8(0)).toBe(2);
    expect(view.getUint8(1)).toBe(1);
    expect(view.getBigUint64(4, false)).toBe(BigInt(128));
    expect(view.getBigUint64(12, false)).toBe(BigInt(32));
    expect(view.getBigUint64(20, false)).toBe(BigInt(24));
    expect(view.getUint32(28, false)).toBe(DEFAULT_KDF_ITERATIONS);
    expect(new TextDecoder().decode(encoded.subarray(96))).toBe("POLYZIP_V2_END!!");

    const decoded = parseVaultV2Footer(encoded, 128 + 32 + 112);
    expect(decoded).toEqual(footer);
  });

  it("returns null for ordinary files but rejects future or malformed V2 footers", () => {
    expect(parseVaultV2Footer(new Uint8Array(112), 112)).toBeNull();

    const future = encodeVaultV2Footer(encryptedFooter());
    future[0] = 3;
    expect(() => parseVaultV2Footer(future, 272)).toThrowError(
      expect.objectContaining({ code: "unsupported-version" }),
    );

    const flags = encodeVaultV2Footer(encryptedFooter());
    flags[1] = 0xff;
    expect(() => parseVaultV2Footer(flags, 272)).toThrowError(
      expect.objectContaining({ code: "invalid-format" }),
    );
  });

  it("keeps uint64 values as bigint and rejects unsafe conversion", () => {
    const offset = BigInt(Number.MAX_SAFE_INTEGER) + BigInt(1);
    const footer = encryptedFooter({ payloadOffset: offset });
    const encoded = encodeVaultV2Footer(footer);
    const decoded = parseVaultV2Footer(encoded, offset + BigInt(32 + 112));
    expect(decoded?.payloadOffset).toBe(offset);
    expect(() => footerToSafeNumbers(decoded!)).toThrowError(
      expect.objectContaining({ code: "size-limit-exceeded" }),
    );
  });
});
