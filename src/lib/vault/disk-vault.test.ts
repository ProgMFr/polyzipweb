import { afterEach, describe, expect, it, vi } from "vitest";
import { zipSync, unzipSync } from "fflate";
import { nodeDiskSpace } from "./testing/node-disk";
import { DiskVaultEngine } from "./disk-vault";
import { createVault, openVault } from "./browser-vault";
import { MAX_COVER_BYTES, MAX_HIDDEN_FILE_BYTES, STREAM_CHUNK_BYTES } from "./limits";
import { encryptDiskPayload, decryptDiskPayload } from "./disk-crypto";
import { encryptAes256Cbc, hmacSha256 } from "./crypto";
import { concatBytes } from "./bytes";
import { readDiskZipMetadata } from "./disk-zip";
import type { VaultProgress } from "./progress";

const spaces: ReturnType<typeof nodeDiskSpace>[] = [];
function setup() { const space = nodeDiskSpace(); spaces.push(space); return { space, engine: new DiskVaultEngine(space) }; }
afterEach(async () => { for (const space of spaces.splice(0)) await space.dispose(); });
const cover = () => new File([new Uint8Array([255, 216, 255, 224])], "cover.jpg", { type: "image/jpeg" });
const sources = () => [{ file: new File(["private text عربي"], "private.txt"), path: "notes/private.txt" }, { file: new File([""], "empty"), path: "empty" }];
const input = () => ({ cover: cover(), sources: sources(), password: "test-password" });

describe("disk-backed V2 compatibility", () => {
  it.each([undefined, "test-password"])("creates vaults readable by the legacy engine (%s)", async (password) => {
    const { engine, space } = setup();
    const result = await engine.create({ ...input(), password });
    expect(space.count).toBe(1); // No plaintext ZIP staging left.
    const file = new File([result.blob], result.fileName);
    const opened = await openVault({ file, password });
    expect(new TextDecoder().decode(opened.entries[0].data)).toBe("private text عربي");
    expect(new Uint8Array(await file.slice(0, 4).arrayBuffer())).toEqual(new Uint8Array([255, 216, 255, 224]));
  });

  it.each([undefined, "test-password"])("opens legacy vaults and lazily previews/downloads/exports (%s)", async (password) => {
    const legacy = await createVault({ ...input(), password });
    const { engine } = setup();
    const opened = await engine.open({ file: new File([legacy.blob], legacy.fileName), password });
    expect(opened.entries).toHaveLength(2);
    expect(opened.entries.every((entry) => !("data" in entry))).toBe(true);
    const preview = await engine.preview({ sessionId: "test", name: "notes/private.txt" });
    expect(new TextDecoder().decode(preview.bytes)).toBe("private text عربي");
    const selected = await engine.downloadSelected({ sessionId: "test", names: ["notes/"] });
    expect(await selected.blob.text()).toBe("private text عربي");
    const all = await engine.downloadSelected({ sessionId: "test", names: ["notes/", "empty"] });
    expect(Object.keys(unzipSync(new Uint8Array(await all.blob.arrayBuffer())))).toEqual(["notes/private.txt", "empty"]);
    expect(unzipSync(new Uint8Array(await engine.exportZip().blob.arrayBuffer()))["empty"]).toHaveLength(0);
  });

  it("rejects incorrect passwords and ciphertext/metadata tampering before any plaintext file is created", async () => {
    const legacy = await createVault(input());
    const bytes = new Uint8Array(await legacy.blob.arrayBuffer());
    for (const [kind, password] of [["password", "wrong"], ["ciphertext", "test-password"], ["metadata", "test-password"]]) {
      const { engine, space } = setup();
      const altered = bytes.slice();
      if (kind === "ciphertext") altered[20] ^= 1;
      if (kind === "metadata") altered[altered.length - 112 + 32] ^= 1;
      const spy = vi.spyOn(space, "create");
      await expect(engine.open({ file: new File([altered], "vault.jpg"), password })).rejects.toMatchObject({ code: "invalid-password" });
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it("supports 500 MiB metadata but rejects oversized sources/cover before reading or allocating", async () => {
    const { engine, space } = setup();
    const tooBig = new File([], "huge.bin");
    Object.defineProperty(tooBig, "size", { value: MAX_HIDDEN_FILE_BYTES + 1 });
    const spy = vi.spyOn(tooBig, "slice");
    await expect(engine.create({ ...input(), sources: [{ file: tooBig, path: "huge.bin" }] })).rejects.toMatchObject({ code: "size-limit-exceeded" });
    expect(spy).not.toHaveBeenCalled();
    const largeCover = cover();
    Object.defineProperty(largeCover, "size", { value: MAX_COVER_BYTES + 1 });
    await expect(engine.create({ ...input(), cover: largeCover })).rejects.toMatchObject({ code: "size-limit-exceeded" });
    expect(space.count).toBe(0);
  });

  it("keeps actual progress stages and never exposes a result before authentication", async () => {
    const { engine } = setup();
    const events: VaultProgress[] = [];
    const result = await engine.create({ ...input(), onProgress: (event) => events.push(event) });
    expect(events.filter((event) => event.phase === "completed").map((event) => event.stage)).toEqual(["compressing", "reading", "deriving-key", "encrypting", "signing", "assembling"]);
    expect(result.analysis.withinProcessingLimit).toBe(true);
    expect(events.at(-1)?.stage).toBe("completed");
  });

  it("rejects unsafe/duplicate paths before writing", async () => {
    const { engine, space } = setup();
    await expect(engine.create({ ...input(), sources: [{ file: new File([], "a"), path: "../a" }] })).rejects.toMatchObject({ code: "unsafe-archive" });
    await expect(engine.create({ ...input(), sources: [{ file: new File([], "a"), path: "A" }, { file: new File([], "a"), path: "a/child" }] })).rejects.toMatchObject({ code: "unsafe-archive" });
    expect(space.count).toBe(0);
  });

  it("cleans staging and partial output on failure", async () => {
    const { engine, space } = setup();
    const create = space.create.bind(space);
    let count = 0;
    vi.spyOn(space, "create").mockImplementation(async (limit) => {
      const file = await create(limit);
      if (++count === 2) vi.spyOn(file, "write").mockImplementation(() => { throw new DOMException("Disk full", "QuotaExceededError"); });
      return file;
    });
    await expect(engine.create(input())).rejects.toMatchObject({ name: "QuotaExceededError" });
    expect(space.count).toBe(0);
  });

  it("opens only metadata, then checks CRC before returning a selected file", async () => {
    const bytes = zipSync({ "file.bin": [new Uint8Array([1, 2, 3]), { level: 0 }] });
    bytes["file.bin".length + 30] ^= 1;
    const { engine, space } = setup();
    await engine.open({ file: new File([bytes], "archive.zip") });
    await expect(engine.downloadSelected({ sessionId: "test", names: ["file.bin"] })).rejects.toMatchObject({ code: "corrupt-archive" });
    expect(space.count).toBe(1); // Retained ZIP only; failed export removed.
  });

  it("rejects a dishonest DEFLATE expanded length and removes its partial download", async () => {
    const original = new Uint8Array(2 * STREAM_CHUNK_BYTES).fill(65);
    const bytes = zipSync({ "bomb.bin": original });
    const view = new DataView(bytes.buffer);
    const central = view.getUint32(bytes.length - 22 + 16, true);
    view.setUint32(22, 1, true);
    view.setUint32(central + 24, 1, true);
    const { engine, space } = setup();
    await engine.open({ file: new File([bytes], "dishonest.zip") });
    await expect(engine.downloadSelected({ sessionId: "test", names: ["bomb.bin"] })).rejects.toMatchObject({ code: "corrupt-archive" });
    expect(space.count).toBe(1);
  });

  it("streams medium compressible files, stored large files and UTF-8 preview boundaries", async () => {
    const { engine, space } = setup();
    const content = "مرحبا ".repeat(100000);
    const result = await engine.create({ ...input(), sources: [{ file: new File([content], "arabic.txt"), path: "arabic.txt" }] });
    const { engine: reader } = setup();
    await reader.open({ file: new File([result.blob], result.fileName), password: "test-password" });
    const preview = await reader.preview({ sessionId: "test", name: "arabic.txt", maxBytes: 23 });
    expect(new TextDecoder("utf-8", { fatal: true }).decode(preview.bytes)).toBeTruthy();
    const next = await reader.preview({ sessionId: "test", name: "arabic.txt", maxBytes: 23, offset: preview.nextOffset! });
    expect(new TextDecoder("utf-8", { fatal: true }).decode(next.bytes)).toBeTruthy();
    expect(space.maxWrite).toBeLessThanOrEqual(STREAM_CHUNK_BYTES + 16);
  });
});

describe("CBC chunk boundaries and HMAC", () => {
  it.each([1, 15, 16, 17, STREAM_CHUNK_BYTES - 1, STREAM_CHUNK_BYTES, STREAM_CHUNK_BYTES + 1, STREAM_CHUNK_BYTES * 2 + 17])("matches WebCrypto at %i bytes", async (length) => {
    const { space } = setup();
    const plain = new Uint8Array(length).map((_, index) => index % 251);
    const key = new Uint8Array(32).fill(7), iv = new Uint8Array(16).fill(13), authKey = new Uint8Array(32).fill(19), metadata = new Uint8Array(64).fill(23);
    const source = await space.create(length); source.write(plain);
    const target = await space.create(length + 16);
    const tag = encryptDiskPayload(source, target, key, authKey, iv, metadata);
    const ciphertext = new Uint8Array(await (await target.blob()).arrayBuffer());
    expect(Buffer.from(ciphertext).equals(Buffer.from(await encryptAes256Cbc(plain, key, iv)))).toBe(true);
    expect(tag).toEqual(await hmacSha256(authKey, concatBytes(metadata, ciphertext)));
    const decrypted = await space.create(length);
    await decryptDiskPayload(new Blob([ciphertext]), decrypted, key, iv);
    expect(Buffer.from(await (await decrypted.blob()).arrayBuffer()).equals(Buffer.from(plain))).toBe(true);
    expect(space.maxRead).toBeLessThanOrEqual(STREAM_CHUNK_BYTES);
  });

  it("bounds the random metadata parser's reads independently of ZIP size", async () => {
    const { space } = setup();
    const bytes = zipSync({ "huge.bin": [new Uint8Array(3 * STREAM_CHUNK_BYTES), { level: 0 }] });
    const file = await space.create(bytes.length); file.write(bytes);
    expect(readDiskZipMetadata(file)[0].originalSize).toBe(3 * STREAM_CHUNK_BYTES);
    expect(space.maxRead).toBeLessThanOrEqual(65557);
  });
});
