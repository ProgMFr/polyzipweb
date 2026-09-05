import { cbc } from "@noble/ciphers/aes.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { equalBytes, ownedBytes } from "./bytes";
import { blobChunks, type ScratchFile } from "./disk-storage";
import { STREAM_CHUNK_BYTES } from "./limits";
import { VaultError } from "./errors";

/** V2 encrypt-then-MAC, byte-for-byte equivalent to whole-buffer WebCrypto.
 * CBC is chained across aligned chunks. Only the FINAL chunk is PKCS#7 padded.
 * HMAC authenticates the existing metadata || ciphertext, not individual chunks.
 */
export function encryptDiskPayload(input: ScratchFile, output: ScratchFile, key: Uint8Array, authKey: Uint8Array, iv: Uint8Array, metadata: Uint8Array, tick?: (bytes: number) => void) {
  const mac = hmac.create(sha256, authKey).update(metadata);
  let chain = ownedBytes(iv);
  try {
    for (let offset = 0; offset < input.size; offset += STREAM_CHUNK_BYTES) {
      const bytes = input.read(offset, Math.min(STREAM_CHUNK_BYTES, input.size - offset));
      const final = offset + bytes.length === input.size;
      try {
        const encrypted = cbc(key, chain, { disablePadding: !final }).encrypt(bytes);
        chain.fill(0);
        chain = ownedBytes(encrypted.subarray(encrypted.length - 16));
        mac.update(encrypted);
        output.write(encrypted);
        tick?.(offset + bytes.length);
      } finally { bytes.fill(0); }
    }
    return ownedBytes(mac.digest());
  } finally { mac.destroy(); chain.fill(0); }
}

export async function authenticateDiskPayload(payload: Blob, tag: Uint8Array, metadata?: Uint8Array, authKey?: Uint8Array, tick?: (bytes: number) => void) {
  const hash = authKey ? hmac.create(sha256, authKey).update(metadata!) : sha256.create();
  let processed = 0;
  try {
    for await (const bytes of blobChunks(payload)) {
      hash.update(bytes);
      processed += bytes.length;
      tick?.(processed);
    }
    return equalBytes(hash.digest(), tag);
  } finally { hash.destroy(); }
}

/** Internal: caller MUST authenticate the entire immutable payload first. */
export async function decryptDiskPayload(payload: Blob, output: ScratchFile, key: Uint8Array, iv: Uint8Array, tick?: (bytes: number) => void) {
  let chain = ownedBytes(iv);
  let processed = 0;
  try {
    for await (const bytes of blobChunks(payload)) {
      processed += bytes.length;
      const next = ownedBytes(bytes.subarray(bytes.length - 16));
      const plain = cbc(key, chain, { disablePadding: processed !== payload.size }).decrypt(bytes);
      chain.fill(0);
      chain = next;
      try { output.write(plain); tick?.(processed); } finally { plain.fill(0); }
    }
  } catch (error) {
    if (error instanceof VaultError || error instanceof DOMException) throw error;
    throw new VaultError("corrupt-archive", "The authenticated encrypted payload is damaged.", { cause: error });
  } finally { chain.fill(0); }
}

export function copyAndHashDiskPayload(input: ScratchFile, output: ScratchFile, tick?: (bytes: number) => void) {
  const hash = sha256.create();
  try {
    for (let offset = 0; offset < input.size; offset += STREAM_CHUNK_BYTES) {
      const bytes = input.read(offset, Math.min(STREAM_CHUNK_BYTES, input.size - offset));
      hash.update(bytes);
      output.write(bytes);
      tick?.(offset + bytes.length);
      bytes.fill(0);
    }
    return ownedBytes(hash.digest());
  } finally { hash.destroy(); }
}
