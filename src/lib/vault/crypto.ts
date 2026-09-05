import { concatBytes, equalBytes, ownedBytes, UTF8 } from "./bytes";
import { VaultError } from "./errors";
import {
  MAX_KDF_ITERATIONS,
  MIN_KDF_ITERATIONS,
  type VaultV2Footer,
} from "./footer";

export interface DerivedVaultKeys {
  encryption: Uint8Array<ArrayBuffer>;
  authentication: Uint8Array<ArrayBuffer>;
  destroy(): void;
}

function webCrypto() {
  const crypto = globalThis.crypto;
  if (!crypto?.subtle) {
    throw new VaultError("operation-failed", "This browser does not provide the Web Crypto API.");
  }
  return crypto;
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  if (!Number.isSafeInteger(length) || length <= 0 || length > 65_536) {
    throw new VaultError("operation-failed", "Invalid cryptographic random byte request.");
  }
  const output = new Uint8Array(length);
  webCrypto().getRandomValues(output);
  return output;
}

export async function deriveVaultKeys(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<DerivedVaultKeys> {
  if (iterations < MIN_KDF_ITERATIONS || iterations > MAX_KDF_ITERATIONS) {
    throw new VaultError("invalid-format", "The PBKDF2 iteration count is outside V2 bounds.");
  }
  if (salt.byteLength !== 16) {
    throw new VaultError("invalid-format", "The V2 PBKDF2 salt must be 16 bytes.");
  }
  const passwordBytes = UTF8.encode(password);
  try {
    const material = await webCrypto().subtle.importKey(
      "raw",
      passwordBytes,
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const bits = await webCrypto().subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: ownedBytes(salt), iterations },
      material,
      512,
    );
    const derived = new Uint8Array(bits);
    const encryption = ownedBytes(derived.subarray(0, 32));
    const authentication = ownedBytes(derived.subarray(32, 64));
    derived.fill(0);
    return {
      encryption,
      authentication,
      destroy() {
        encryption.fill(0);
        authentication.fill(0);
      },
    };
  } finally {
    passwordBytes.fill(0);
  }
}

export async function encryptAes256Cbc(
  plaintext: Uint8Array,
  keyBytes: Uint8Array,
  iv: Uint8Array,
) {
  if (keyBytes.byteLength !== 32 || iv.byteLength !== 16) {
    throw new VaultError("invalid-format", "AES-256-CBC requires a 32-byte key and 16-byte IV.");
  }
  const key = await webCrypto().subtle.importKey(
    "raw",
    ownedBytes(keyBytes),
    { name: "AES-CBC" },
    false,
    ["encrypt"],
  );
  return new Uint8Array(
    await webCrypto().subtle.encrypt(
      { name: "AES-CBC", iv: ownedBytes(iv) },
      key,
      ownedBytes(plaintext),
    ),
  );
}

export async function decryptAes256Cbc(
  ciphertext: Uint8Array,
  keyBytes: Uint8Array,
  iv: Uint8Array,
) {
  if (keyBytes.byteLength !== 32 || iv.byteLength !== 16 || ciphertext.byteLength % 16 !== 0) {
    throw new VaultError("invalid-format", "The AES-256-CBC parameters are invalid.");
  }
  const key = await webCrypto().subtle.importKey(
    "raw",
    ownedBytes(keyBytes),
    { name: "AES-CBC" },
    false,
    ["decrypt"],
  );
  try {
    return new Uint8Array(
      await webCrypto().subtle.decrypt(
        { name: "AES-CBC", iv: ownedBytes(iv) },
        key,
        ownedBytes(ciphertext),
      ),
    );
  } catch (error) {
    throw new VaultError("invalid-password", "Incorrect password or damaged encrypted data.", {
      cause: error,
    });
  }
}

async function importHmacKey(keyBytes: Uint8Array, usage: "sign" | "verify") {
  if (keyBytes.byteLength !== 32) {
    throw new VaultError("invalid-format", "The HMAC-SHA256 key must be 32 bytes.");
  }
  return webCrypto().subtle.importKey(
    "raw",
    ownedBytes(keyBytes),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

export async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array) {
  const key = await importHmacKey(keyBytes, "sign");
  return new Uint8Array(await webCrypto().subtle.sign("HMAC", key, ownedBytes(data)));
}

export async function verifyHmacSha256(
  keyBytes: Uint8Array,
  expected: Uint8Array,
  data: Uint8Array,
) {
  if (expected.byteLength !== 32) return false;
  const key = await importHmacKey(keyBytes, "verify");
  return webCrypto().subtle.verify("HMAC", key, ownedBytes(expected), ownedBytes(data));
}

export async function sha256(data: Uint8Array) {
  return new Uint8Array(await webCrypto().subtle.digest("SHA-256", ownedBytes(data)));
}

export async function verifyUnencryptedPayload(payload: Uint8Array, footer: VaultV2Footer) {
  return equalBytes(await sha256(payload), footer.tag);
}

export async function authenticateEncryptedPayload(
  metadata: Uint8Array,
  payload: Uint8Array,
  expectedTag: Uint8Array,
  authenticationKey: Uint8Array,
) {
  return verifyHmacSha256(
    authenticationKey,
    expectedTag,
    concatBytes(metadata, payload),
  );
}
