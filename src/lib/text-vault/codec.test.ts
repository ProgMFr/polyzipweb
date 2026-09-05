import { Deflate, deflateSync, unzlibSync, zlibSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";

import { concatBytes, UTF8 } from "../vault/bytes";
import { MAX_TEXT_MESSAGE_BYTES, hideText, revealText } from "./codec";

vi.mock("fflate", { spy: true });

afterEach(() => vi.clearAllMocks());

const DIACRITICS = ["\u064e", "\u064f", "\u0650", "\u064b"] as const;

function encodeCarrierBytes(bytes: Uint8Array) {
  let output = "Fixture carrier";
  for (const byte of bytes) {
    output +=
      DIACRITICS[(byte >> 6) & 3] +
      DIACRITICS[(byte >> 4) & 3] +
      DIACRITICS[(byte >> 2) & 3] +
      DIACRITICS[byte & 3];
  }
  return output;
}

async function legacyFixture(message: string, password: string) {
  return legacyPayloadFixture(zlibSync(UTF8.encode(message)), password);
}

async function legacyPayloadFixture(compressed: Uint8Array<ArrayBuffer>, password: string) {
  const passwordHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(password)),
  );
  const key = await crypto.subtle.importKey("raw", passwordHash, "AES-CBC", false, ["encrypt"]);
  const iv = Uint8Array.from({ length: 16 }, (_, index) => index + 1);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-CBC", iv },
      key,
      compressed,
    ),
  );
  const bytes = new Uint8Array(iv.length + ciphertext.length);
  bytes.set(iv);
  bytes.set(ciphertext, iv.length);
  return encodeCarrierBytes(bytes);
}

// Build the PZTXT2 envelope independently of the production crypto helpers.
// These fixtures also pin the KDF split, iterations, IV, and HMAC byte ordering.
async function authenticatedPayloadFixture(compressed: Uint8Array<ArrayBuffer>, password: string) {
  const salt = Uint8Array.from({ length: 16 }, (_, index) => index + 17);
  const iv = Uint8Array.from({ length: 16 }, (_, index) => index + 1);
  const material = await crypto.subtle.importKey("raw", UTF8.encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const derived = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 150_000 },
    material,
    512,
  ));
  const encryptionKey = await crypto.subtle.importKey("raw", derived.subarray(0, 32), "AES-CBC", false, [
    "encrypt",
  ]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-CBC", iv }, encryptionKey, compressed,
  ));
  const authenticated = concatBytes(UTF8.encode("PZTXT2"), salt, iv, ciphertext);
  const authenticationKey = await crypto.subtle.importKey(
    "raw", derived.subarray(32), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const tag = new Uint8Array(await crypto.subtle.sign("HMAC", authenticationKey, authenticated));
  derived.fill(0);
  return encodeCarrierBytes(concatBytes(authenticated, tag));
}

function storedBlockOverflowFixture() {
  const source = new Uint8Array(MAX_TEXT_MESSAGE_BYTES + 32).fill(65);
  const chunks: Uint8Array[] = [Uint8Array.of(0x78, 0x9c)];
  const compressor = new Deflate((chunk) => chunks.push(chunk));
  compressor.push(source.subarray(0, MAX_TEXT_MESSAGE_BYTES));
  // Sync flush permits a separate final DEFLATE stream to follow at a byte
  // boundary. Force the final block to be stored to exercise TypedArray.set.
  compressor.flush(true);
  chunks.push(deflateSync(source.subarray(MAX_TEXT_MESSAGE_BYTES), { level: 0 }));
  let low = 1;
  let high = 0;
  for (const byte of source) {
    low = (low + byte) % 65521;
    high = (high + low) % 65521;
  }
  const checksum = new Uint8Array(4);
  new DataView(checksum.buffer).setUint32(0, ((high << 16) | low) >>> 0);
  return concatBytes(...chunks, checksum);
}

function expectFixedInflationBuffer() {
  const calls = vi.mocked(unzlibSync).mock.calls;
  expect(calls).toHaveLength(1);
  const output = calls[0][1]?.out;
  expect(output).toBeInstanceOf(Uint8Array);
  expect(output?.byteLength).toBe(MAX_TEXT_MESSAGE_BYTES + 1);
  // Plaintext is cleared after conversion or error; the immutable returned
  // string remains the caller's responsibility.
  expect(output?.every((byte) => byte === 0)).toBe(true);
}

describe("Text Vault codec", () => {
  it("hides and reveals authenticated PZTXT2 content", async () => {
    const hidden = await hideText("private message", "strong-password", "Hello from PolyZip");
    expect(hidden.replace(/[\u064b-\u0650]/g, "")).toContain("Hello");
    await expect(revealText(hidden, "strong-password")).resolves.toBe("private message");
    await expect(revealText(hidden, "wrong-password")).rejects.toMatchObject({
      code: "invalid-password",
    });
  });

  it("reveals legacy Flutter-compatible IV+ciphertext carriers", async () => {
    const fixture = await legacyFixture("legacy secret", "legacy-password");
    await expect(revealText(fixture, "legacy-password")).resolves.toBe("legacy secret");
  });

  it("rejects ordinary or malformed text", async () => {
    await expect(revealText("ordinary text", "password")).rejects.toMatchObject({
      code: "invalid-format",
    });
  });
});

describe.each([
  ["authenticated PZTXT2", authenticatedPayloadFixture],
  ["legacy", legacyPayloadFixture],
] as const)("bounded %s text inflation", (_format, makeFixture) => {
  it("accepts a message exactly at the UTF-8 byte limit", async () => {
    const message = "م".repeat(MAX_TEXT_MESSAGE_BYTES / 2);
    const hidden = await makeFixture(zlibSync(UTF8.encode(message)), "fixture-password");
    await expect(revealText(hidden, "fixture-password")).resolves.toBe(message);
    expectFixedInflationBuffer();
  });

  it.each([MAX_TEXT_MESSAGE_BYTES + 1, MAX_TEXT_MESSAGE_BYTES * 64])(
    "rejects %i bytes of expansion using a fixed output buffer",
    async (expandedSize) => {
      const compressed = zlibSync(new Uint8Array(expandedSize).fill(65));
      expect(compressed.byteLength).toBeLessThan(MAX_TEXT_MESSAGE_BYTES);
      const hidden = await makeFixture(compressed, "fixture-password");
      await expect(revealText(hidden, "fixture-password")).rejects.toMatchObject({
        code: "size-limit-exceeded",
      });
      expectFixedInflationBuffer();
    },
  );

  it("rejects a stored-block overflow without allocating the claimed output", async () => {
    const compressed = storedBlockOverflowFixture();
    expect(compressed.byteLength).toBeLessThan(1024);
    const hidden = await makeFixture(compressed, "fixture-password");
    await expect(revealText(hidden, "fixture-password")).rejects.toMatchObject({
      code: "size-limit-exceeded",
    });
    expectFixedInflationBuffer();
  });
});

describe("text authentication and corruption", () => {
  it("authenticates before inflating a tampered PZTXT2 expansion payload", async () => {
    const compressed = zlibSync(new Uint8Array(MAX_TEXT_MESSAGE_BYTES * 2).fill(65));
    const hidden = await authenticatedPayloadFixture(compressed, "fixture-password");
    const finalMark = DIACRITICS.indexOf(hidden.at(-1) as typeof DIACRITICS[number]);
    const tampered = hidden.slice(0, -1) + DIACRITICS[(finalMark + 1) % 4];
    await expect(revealText(tampered, "fixture-password")).rejects.toMatchObject({
      code: "invalid-password",
    });
    expect(unzlibSync).not.toHaveBeenCalled();
  });

  it("reports invalid UTF-8 as damaged authenticated content", async () => {
    const hidden = await authenticatedPayloadFixture(zlibSync(Uint8Array.of(0xff)), "fixture-password");
    await expect(revealText(hidden, "fixture-password")).rejects.toMatchObject({ code: "corrupt-archive" });
    expectFixedInflationBuffer();
  });

  it("rejects malformed compressed content and clears its fixed output buffer", async () => {
    const hidden = await authenticatedPayloadFixture(Uint8Array.of(0, 0, 0, 0), "fixture-password");
    await expect(revealText(hidden, "fixture-password")).rejects.toMatchObject({ code: "corrupt-archive" });
    expectFixedInflationBuffer();
  });
});
