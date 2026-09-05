import { VaultError } from "./errors";

export const UTF8 = new TextEncoder();

export function concatBytes(...parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const length = parts.reduce((total, part) => total + part.byteLength, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

export function ownedBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(bytes);
}

export function equalBytes(left: Uint8Array, right: Uint8Array) {
  if (left.byteLength !== right.byteLength) return false;
  let difference = 0;
  for (let index = 0; index < left.byteLength; index += 1) {
    difference |= left[index] ^ right[index];
  }
  return difference === 0;
}

export function safeBigIntToNumber(value: bigint, label: string) {
  if (value < BigInt(0) || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new VaultError("size-limit-exceeded", `${label} is outside the browser's safe range.`);
  }
  return Number(value);
}

export function assertByteLength(bytes: Uint8Array, expected: number, label: string) {
  if (bytes.byteLength !== expected) {
    throw new VaultError("invalid-format", `${label} must be exactly ${expected} bytes.`);
  }
}
