import { unzlibSync, zlibSync } from "fflate";

import { concatBytes, equalBytes, UTF8 } from "../vault/bytes";
import {
  decryptAes256Cbc,
  deriveVaultKeys,
  encryptAes256Cbc,
  hmacSha256,
  randomBytes,
  sha256,
  verifyHmacSha256,
} from "../vault/crypto";
import { VaultError } from "../vault/errors";
import { reportProgress, type VaultProgressCallback } from "../vault/progress";
import { MAX_TEXT_CARRIER_CHARACTERS, MAX_TEXT_MESSAGE_BYTES } from "./limits";

export { MAX_TEXT_CARRIER_CHARACTERS, MAX_TEXT_MESSAGE_BYTES } from "./limits";

const TEXT_MAGIC = UTF8.encode("PZTXT2");
const TEXT_KDF_ITERATIONS = 150_000;
const DIACRITICS = ["\u064e", "\u064f", "\u0650", "\u064b"] as const;
const DIACRITIC_VALUES: ReadonlyMap<string, number> = new Map<string, number>(
  DIACRITICS.map((value, index) => [value, index]),
);

export interface HideTextOptions {
  message: string;
  password: string;
  decoy: string;
}

export interface RevealTextOptions {
  text: string;
  password: string;
}

function assertTextSize(byteLength: number, label: string) {
  if (byteLength > MAX_TEXT_MESSAGE_BYTES) {
    throw new VaultError(
      "size-limit-exceeded",
      `${label} exceeds the ${MAX_TEXT_MESSAGE_BYTES / 1024} KB text-vault limit.`,
    );
  }
}

function decodeBoundedMessage(compressed: Uint8Array) {
  // fflate's caller-provided `out` buffer never grows. A spare sentinel byte
  // distinguishes an exactly-at-limit message from a truncated oversized one.
  // Do not replace this with a size check after an unbounded unzlibSync call.
  const output = new Uint8Array(MAX_TEXT_MESSAGE_BYTES + 1);
  try {
    let message: Uint8Array<ArrayBuffer>;
    try {
      message = unzlibSync(compressed, { out: output });
    } catch (error) {
      // Unlike DEFLATE's indexed writes (which truncate), stored blocks use
      // TypedArray.set and throw if they exceed the same fixed output budget.
      if (error instanceof RangeError) {
        throw new VaultError(
          "size-limit-exceeded",
          `Revealed message exceeds the ${MAX_TEXT_MESSAGE_BYTES / 1024} KB text-vault limit.`,
          { cause: error },
        );
      }
      throw error;
    }
    assertTextSize(message.byteLength, "Revealed message");
    return new TextDecoder("utf-8", { fatal: true }).decode(message);
  } finally {
    output.fill(0);
  }
}

function startsWith(bytes: Uint8Array, prefix: Uint8Array) {
  return bytes.byteLength >= prefix.byteLength && equalBytes(bytes.subarray(0, prefix.length), prefix);
}

function encodeHiddenBytes(bytes: Uint8Array) {
  let output = "";
  for (const byte of bytes) {
    output +=
      DIACRITICS[(byte >> 6) & 3] +
      DIACRITICS[(byte >> 4) & 3] +
      DIACRITICS[(byte >> 2) & 3] +
      DIACRITICS[byte & 3];
  }
  return output;
}

function decodeHiddenBytes(text: string) {
  if (text.length > MAX_TEXT_CARRIER_CHARACTERS) {
    throw new VaultError("size-limit-exceeded", "The hidden-text carrier is too large.");
  }
  let valueCount = 0;
  for (const character of text) {
    if (DIACRITIC_VALUES.has(character)) valueCount += 1;
  }
  if (valueCount === 0 || valueCount % 4 !== 0) {
    throw new VaultError("invalid-format", "No valid hidden message was found.");
  }
  const byteLength = valueCount / 4;
  if (byteLength > MAX_TEXT_MESSAGE_BYTES + 128) {
    throw new VaultError("size-limit-exceeded", "The encoded hidden message is too large.");
  }
  const bytes = new Uint8Array(byteLength);
  let valueIndex = 0;
  let currentByte = 0;
  for (const character of text) {
    const value = DIACRITIC_VALUES.get(character);
    if (value === undefined) continue;
    currentByte = (currentByte << 2) | value;
    valueIndex += 1;
    if (valueIndex % 4 === 0) {
      bytes[valueIndex / 4 - 1] = currentByte;
      currentByte = 0;
    }
  }
  return bytes;
}

function repeatDecoy(decoy: string, hiddenCharacters: number) {
  const trimmed = decoy.trim();
  const minimumVisibleLength = Math.max(1, Math.ceil(hiddenCharacters / 2));
  let output = trimmed;
  while (output.length < minimumVisibleLength) output += ` ${trimmed}`;
  return output;
}

function injectHiddenText(visible: string, hidden: string) {
  const visibleRunes = Array.from(visible);
  const hiddenRunes = Array.from(hidden);
  let output = "";
  let hiddenIndex = 0;
  let accumulator = 0;
  const density = hiddenRunes.length / visibleRunes.length;
  for (const rune of visibleRunes) {
    output += rune;
    accumulator += density;
    while (accumulator >= 1 && hiddenIndex < hiddenRunes.length) {
      output += hiddenRunes[hiddenIndex];
      hiddenIndex += 1;
      accumulator -= 1;
    }
  }
  while (hiddenIndex < hiddenRunes.length) {
    output += hiddenRunes[hiddenIndex];
    hiddenIndex += 1;
  }
  return output;
}

function hideOptions(
  optionsOrMessage: HideTextOptions | string,
  password?: string,
  decoy?: string,
): HideTextOptions {
  return typeof optionsOrMessage === "string"
    ? { message: optionsOrMessage, password: password ?? "", decoy: decoy ?? "" }
    : optionsOrMessage;
}

export async function hideText(options: HideTextOptions, onProgress?: VaultProgressCallback): Promise<string>;
export async function hideText(message: string, password: string, decoy: string): Promise<string>;
export async function hideText(
  optionsOrMessage: HideTextOptions | string,
  positionalPassword?: string | VaultProgressCallback,
  positionalDecoy?: string,
) {
  const onProgress = typeof positionalPassword === "function" ? positionalPassword : undefined;
  const { message, password, decoy } = hideOptions(
    optionsOrMessage,
    typeof positionalPassword === "string" ? positionalPassword : undefined,
    positionalDecoy,
  );
  if (!message || !password || !decoy.trim()) {
    throw new VaultError("operation-failed", "Message, password, and decoy are required.");
  }
  const messageBytes = UTF8.encode(message);
  assertTextSize(messageBytes.byteLength, "Hidden message");
  reportProgress(onProgress, "compressing", "started", messageBytes.byteLength);
  const compressed = zlibSync(messageBytes);
  assertTextSize(compressed.byteLength, "Compressed hidden message");
  reportProgress(onProgress, "compressing", "completed", messageBytes.byteLength);
  const salt = randomBytes(16);
  const iv = randomBytes(16);
  reportProgress(onProgress, "deriving-key", "started");
  const keys = await deriveVaultKeys(password, salt, TEXT_KDF_ITERATIONS);
  try {
    reportProgress(onProgress, "deriving-key", "completed");
    reportProgress(onProgress, "encrypting", "started", compressed.byteLength);
    const ciphertext = await encryptAes256Cbc(compressed, keys.encryption, iv);
    reportProgress(onProgress, "encrypting", "completed", compressed.byteLength);
    const authenticated = concatBytes(TEXT_MAGIC, salt, iv, ciphertext);
    reportProgress(onProgress, "signing", "started", authenticated.byteLength);
    const tag = await hmacSha256(keys.authentication, authenticated);
    reportProgress(onProgress, "signing", "completed", authenticated.byteLength);
    reportProgress(onProgress, "encoding-text", "started");
    const hidden = encodeHiddenBytes(concatBytes(authenticated, tag));
    const result = injectHiddenText(repeatDecoy(decoy, hidden.length), hidden);
    reportProgress(onProgress, "encoding-text", "completed");
    return result;
  } finally {
    keys.destroy();
    messageBytes.fill(0);
    compressed.fill(0);
  }
}

function revealOptions(
  optionsOrText: RevealTextOptions | string,
  password?: string,
): RevealTextOptions {
  return typeof optionsOrText === "string"
    ? { text: optionsOrText, password: password ?? "" }
    : optionsOrText;
}

async function revealV2(bytes: Uint8Array, password: string, onProgress?: VaultProgressCallback) {
  const headerLength = TEXT_MAGIC.byteLength + 16 + 16;
  if (bytes.byteLength < headerLength + 32 + 16) {
    throw new VaultError("invalid-format", "The hidden message is truncated.");
  }
  const salt = bytes.slice(6, 22);
  const iv = bytes.slice(22, 38);
  const ciphertext = bytes.slice(38, bytes.length - 32);
  const expectedTag = bytes.slice(bytes.length - 32);
  const authenticated = bytes.slice(0, bytes.length - 32);
  reportProgress(onProgress, "deriving-key", "started");
  const keys = await deriveVaultKeys(password, salt, TEXT_KDF_ITERATIONS);
  try {
    reportProgress(onProgress, "deriving-key", "completed");
    reportProgress(onProgress, "authenticating", "started", authenticated.byteLength);
    if (!(await verifyHmacSha256(keys.authentication, expectedTag, authenticated))) {
      throw new VaultError("invalid-password", "Incorrect password or damaged text.");
    }
    reportProgress(onProgress, "authenticating", "completed", authenticated.byteLength);
    reportProgress(onProgress, "decrypting", "started", ciphertext.byteLength);
    const compressed = await decryptAes256Cbc(ciphertext, keys.encryption, iv);
    try {
      reportProgress(onProgress, "decrypting", "completed", ciphertext.byteLength);
      reportProgress(onProgress, "decompressing", "started", compressed.byteLength);
      const result = decodeBoundedMessage(compressed);
      reportProgress(onProgress, "decompressing", "completed", compressed.byteLength);
      return result;
    } catch (error) {
      if (error instanceof VaultError) throw error;
      throw new VaultError("corrupt-archive", "The hidden message is damaged.", { cause: error });
    } finally {
      compressed.fill(0);
    }
  } finally {
    keys.destroy();
  }
}

async function revealLegacy(bytes: Uint8Array, password: string, onProgress?: VaultProgressCallback) {
  if (bytes.byteLength < 32) {
    throw new VaultError("invalid-format", "The legacy hidden message is truncated.");
  }
  reportProgress(onProgress, "deriving-key", "started");
  const key = await sha256(UTF8.encode(password));
  try {
    reportProgress(onProgress, "deriving-key", "completed");
    reportProgress(onProgress, "decrypting", "started", bytes.byteLength - 16);
    const compressed = await decryptAes256Cbc(bytes.slice(16), key, bytes.slice(0, 16));
    try {
      reportProgress(onProgress, "decrypting", "completed", bytes.byteLength - 16);
      reportProgress(onProgress, "decompressing", "started", compressed.byteLength);
      const result = decodeBoundedMessage(compressed);
      reportProgress(onProgress, "decompressing", "completed", compressed.byteLength);
      return result;
    } finally {
      compressed.fill(0);
    }
  } catch (error) {
    if (error instanceof VaultError && error.code === "size-limit-exceeded") throw error;
    throw new VaultError("invalid-password", "Incorrect password or damaged text.", {
      cause: error,
    });
  } finally {
    key.fill(0);
  }
}

export async function revealText(options: RevealTextOptions, onProgress?: VaultProgressCallback): Promise<string>;
export async function revealText(text: string, password: string): Promise<string>;
export async function revealText(optionsOrText: RevealTextOptions | string, positionalPassword?: string | VaultProgressCallback) {
  const onProgress = typeof positionalPassword === "function" ? positionalPassword : undefined;
  const { text, password } = revealOptions(optionsOrText, typeof positionalPassword === "string" ? positionalPassword : undefined);
  reportProgress(onProgress, "decoding-text", "started");
  const bytes = decodeHiddenBytes(text);
  if (bytes.byteLength < 32) {
    throw new VaultError("invalid-format", "No valid hidden message was found.");
  }
  reportProgress(onProgress, "decoding-text", "completed");
  return startsWith(bytes, TEXT_MAGIC) ? revealV2(bytes, password, onProgress) : revealLegacy(bytes, password, onProgress);
}
