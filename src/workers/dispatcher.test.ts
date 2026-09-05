import { unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";

import {
  MAX_RASTER_PREVIEW_BYTES,
  MAX_TEXT_PREVIEW_BYTES,
  OPERATION_PROTOCOL_VERSION,
  type OperationName,
  type OperationPayloads,
  type OperationRequest,
  type OperationResponse,
  type OperationResults,
} from "../lib/operations/protocol";
import { VaultError } from "../lib/vault/errors";
import { MAX_IN_MEMORY_BYTES } from "../lib/vault/limits";
import { MAX_TEXT_CARRIER_CHARACTERS, MAX_TEXT_MESSAGE_BYTES } from "../lib/text-vault/limits";
import { createOperationDispatcher } from "./dispatcher";

function harness() {
  const messages: OperationResponse[] = [];
  let sequence = 0;
  const dispatcher = createOperationDispatcher((message, transfer) => {
    // Real structured cloning and transfers catch accidental session detachment.
    messages.push(structuredClone(message, { transfer: transfer ?? [] }));
  });
  async function call<K extends OperationName>(operation: K, payload: OperationPayloads[K]): Promise<OperationResults[K]> {
    const operationId = `test:${++sequence}`;
    await dispatcher.dispatch({
      version: OPERATION_PROTOCOL_VERSION,
      type: "request", operationId, operation, payload,
    } as OperationRequest);
    const response = messages.find((message) => message.operationId === operationId && message.type !== "progress");
    if (!response) throw new Error("No final Worker response");
    if (response.type === "error") throw new VaultError(response.error.code, response.error.message);
    if (response.type !== "result") throw new Error("Unexpected Worker response");
    return response.result as OperationResults[K];
  }
  return { ...dispatcher, messages, call };
}

function fixture(secret = "private archive test content") {
  return {
    cover: new File([Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])], "cover.jpg", { type: "image/jpeg" }),
    sources: [
      { file: new File([secret], "private.txt"), path: "notes/private.txt" },
      { file: new File(["second file"], "other.txt"), path: "notes/other.txt" },
    ],
  };
}

async function openFixture(engine: ReturnType<typeof harness>, secret?: string, password?: string) {
  const created = await engine.call("create", { ...fixture(secret), password });
  const file = new File([created.blob], created.fileName, { type: created.blob.type });
  const opened = await engine.call("open", { file, password });
  return { file, created, opened };
}

describe("Worker dispatcher with the real vault domain", () => {
  it("reports actual create stages in execution order and no invented encryption for plain vaults", async () => {
    const engine = harness();
    const stages = () => engine.messages.flatMap((message) => message.type === "progress" &&
      (message.progress.phase === "completed" || message.progress.stage === "completed") ? [message.progress.stage] : []);
    await engine.call("create", { ...fixture(), password: "step-test-password" });
    expect(stages()).toEqual(["reading", "compressing", "deriving-key", "encrypting", "signing", "assembling", "completed"]);
    engine.messages.length = 0;
    await engine.call("create", fixture());
    expect(stages()).toEqual(["reading", "compressing", "signing", "assembling", "completed"]);
    engine.dispose();
  });

  it("reports the real text pipeline, with no decrypt/decompress success after a bad password", async () => {
    const engine = harness();
    const completed = () => engine.messages.flatMap((message) => message.type === "progress" &&
      (message.progress.phase === "completed" || message.progress.stage === "completed") ? [message.progress.stage] : []);
    const hidden = await engine.call("hideText", { message: "private-step-test", password: "step-password", decoy: "decoy" });
    expect(completed()).toEqual(["compressing", "deriving-key", "encrypting", "signing", "encoding-text", "completed"]);
    const progressOutput = engine.messages.filter((message) => message.type === "progress");
    expect(JSON.stringify(progressOutput)).not.toMatch(/private-step-test|step-password|decoy/);
    engine.messages.length = 0;
    await engine.call("revealText", { text: hidden, password: "step-password" });
    expect(completed()).toEqual(["decoding-text", "deriving-key", "authenticating", "decrypting", "decompressing", "completed"]);
    engine.messages.length = 0;
    await expect(engine.call("revealText", { text: hidden, password: "wrong-password" })).rejects.toMatchObject({ code: "invalid-password" });
    expect(completed()).toEqual(["decoding-text", "deriving-key"]);
    expect(engine.messages.some((message) => message.type === "progress" && message.progress.stage === "decrypting")).toBe(false);
    engine.dispose();
  });

  it("reports preview/export stages only when those operations are invoked", async () => {
    const engine = harness();
    const { opened } = await openFixture(engine);
    engine.messages.length = 0;
    await engine.call("preview", { sessionId: opened.sessionId, name: "notes/private.txt" });
    expect(engine.messages.filter((message) => message.type === "progress").map((message) => message.progress.stage)).toEqual(["previewing", "previewing", "completed"]);
    engine.messages.length = 0;
    await engine.call("exportZip", { sessionId: opened.sessionId });
    expect(engine.messages.filter((message) => message.type === "progress").map((message) => message.progress.stage)).toEqual(["exporting", "exporting", "completed"]);
    engine.dispose();
  });

  it.each([undefined, "correct-worker-password"])("round-trips a V2 vault while returning only entry metadata (%s)", async (password) => {
    const engine = harness();
    const { file, created, opened } = await openFixture(engine, undefined, password);
    expect(created.analysis.encrypted).toBe(Boolean(password));
    expect(Object.keys(opened).sort()).toEqual(["analysis", "entries", "sessionId"]);
    expect(opened.entries).toHaveLength(2);
    for (const entry of opened.entries) {
      expect(Object.keys(entry).sort()).toEqual(["compressedSize", "isDirectory", "name", "size"]);
    }
    expect(JSON.stringify(opened)).not.toContain("private archive test content");
    await expect(engine.call("analyze", { file })).resolves.toMatchObject({ format: "v2", encrypted: Boolean(password) });
    const download = await engine.call("downloadSelected", { sessionId: opened.sessionId, names: ["notes/private.txt"] });
    expect(download.fileName).toBe("private.txt");
    expect(await download.blob.text()).toBe("private archive test content");
    expect(engine.messages.some((message) => message.type === "progress" && message.progress.stage === "compressing")).toBe(true);
    engine.dispose();
  });

  it("transfers copied 64KiB text pages without detaching data needed for later previews/downloads/export", async () => {
    const engine = harness();
    const secret = "A" + "مرحبا".repeat(9_000);
    const { opened } = await openFixture(engine, secret);
    const first = await engine.call("preview", { sessionId: opened.sessionId, name: "notes/private.txt" });
    expect(first.bytes.byteLength).toBeLessThanOrEqual(MAX_TEXT_PREVIEW_BYTES);
    expect(first.truncated).toBe(true);
    expect(first.nextOffset).not.toBeNull();
    const repeated = await engine.call("preview", { sessionId: opened.sessionId, name: "notes/private.txt" });
    expect(repeated.bytes).toEqual(first.bytes);
    const second = await engine.call("preview", {
      sessionId: opened.sessionId, name: "notes/private.txt", offset: first.nextOffset!,
    });
    expect(second.nextOffset).toBeNull();
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(first.bytes) + new TextDecoder("utf-8", { fatal: true }).decode(second.bytes);
    expect(decoded).toBe(secret);

    const exported = await engine.call("exportZip", { sessionId: opened.sessionId });
    const zip = unzipSync(new Uint8Array(await exported.blob.arrayBuffer()));
    expect(new TextDecoder().decode(zip["notes/private.txt"])).toBe(secret);
    const raw = await engine.call("downloadSelected", { sessionId: opened.sessionId, names: ["notes/private.txt"] });
    expect(await raw.blob.text()).toBe(secret);
    engine.dispose();
  });

  it("enforces preview byte, offset, and raster whole-file limits", async () => {
    const engine = harness();
    const { opened } = await openFixture(engine, "readable text");
    const base = { sessionId: opened.sessionId, name: "notes/private.txt" };
    for (const maxBytes of [0, -1, MAX_TEXT_PREVIEW_BYTES + 1]) {
      await expect(engine.call("preview", { ...base, maxBytes })).rejects.toMatchObject({ code: "size-limit-exceeded" });
    }
    for (const offset of [-1, 1.5, 1000]) {
      await expect(engine.call("preview", { ...base, offset })).rejects.toMatchObject({ code: "invalid-format" });
    }
    await expect(engine.call("preview", { ...base, kind: "raster", offset: 1 })).rejects.toMatchObject({ code: "size-limit-exceeded" });
    await expect(engine.call("preview", { ...base, kind: "raster", maxBytes: MAX_RASTER_PREVIEW_BYTES + 1 })).rejects.toMatchObject({ code: "size-limit-exceeded" });
    await expect(engine.call("preview", { ...base, name: "../private.txt" })).rejects.toMatchObject({ code: "unsafe-archive" });
    engine.dispose();
  });

  it("retains store-only policy above8MiB when repacking selected entries inside Worker", async () => {
    const engine = harness();
    const largeBytes = new Uint8Array(8 * 1024 * 1024 + 1).fill(65);
    const input = fixture();
    input.sources[0] = { file: new File([largeBytes], "large.bin"), path: "large.bin" };
    const created = await engine.call("create", input);
    const opened = await engine.call("open", { file: new File([created.blob], created.fileName) });
    const selected = await engine.call("downloadSelected", {
      sessionId: opened.sessionId, names: ["large.bin", "notes/other.txt"], fileName: "selected.zip",
    });
    expect(selected.fileName).toBe("selected.zip");
    const methods: Record<string, number> = {};
    unzipSync(new Uint8Array(await selected.blob.arrayBuffer()), { filter: (entry) => {
      methods[entry.name] = entry.compression;
      return false;
    } });
    expect(methods["large.bin"]).toBe(0);
    expect(methods["notes/other.txt"]).toBe(8);
    engine.dispose();
  });

  it("returns a clear invalid-session error after a newer archive replaces old state", async () => {
    const engine = harness();
    const first = await openFixture(engine);
    const second = await engine.call("open", { file: first.file });
    expect(second.sessionId).not.toBe(first.opened.sessionId);
    await expect(engine.call("exportZip", { sessionId: first.opened.sessionId })).rejects.toMatchObject({
      code: "operation-failed", message: expect.stringContaining("Reopen the archive"),
    });
    await expect(engine.call("downloadSelected", { sessionId: second.sessionId, names: [] })).rejects.toMatchObject({ code: "file-not-found" });
    await expect(engine.call("preview", { sessionId: second.sessionId, name: "missing.txt" })).rejects.toMatchObject({ code: "file-not-found" });
    engine.dispose();
  });

  it("does not expose decrypted metadata on wrong passwords or tampered encrypted payloads", async () => {
    const engine = harness();
    const created = await engine.call("create", { ...fixture(), password: "correct-password" });
    const file = new File([created.blob], created.fileName);
    await expect(engine.call("open", { file, password: "wrong-password" })).rejects.toMatchObject({ code: "invalid-password" });
    const tampered = new Uint8Array(await created.blob.arrayBuffer());
    tampered[created.analysis.payloadOffset + 1] ^= 0xff;
    await expect(engine.call("open", { file: new File([tampered], created.fileName), password: "correct-password" })).rejects.toMatchObject({ code: "invalid-password" });
    expect(engine.messages.some((message) => message.type === "result" && message.operation === "open")).toBe(false);
    engine.dispose();
  });

  it("preserves the64MiB input cap before reading oversized sources", async () => {
    const engine = harness();
    const oversized = {
      name: "huge.bin", size: MAX_IN_MEMORY_BYTES + 1,
      arrayBuffer: vi.fn(() => Promise.reject(new Error("must not read"))),
    } as unknown as File;
    await expect(engine.call("create", { cover: fixture().cover, sources: [{ file: oversized, path: "huge.bin" }] })).rejects.toMatchObject({ code: "size-limit-exceeded" });
    expect(oversized.arrayBuffer).not.toHaveBeenCalled();
    engine.dispose();
  });

  it("runs authenticated hide/reveal through the same operation protocol", async () => {
    const engine = harness();
    const hidden = await engine.call("hideText", { message: "رسالة خاصة", password: "test-password", decoy: "Hello from PolyZip" });
    await expect(engine.call("revealText", { text: hidden, password: "test-password" })).resolves.toBe("رسالة خاصة");
    await expect(engine.call("revealText", { text: hidden, password: "wrong-password" })).rejects.toMatchObject({ code: "invalid-password" });
    engine.dispose();
  });

  it("rejects obviously oversized hidden input before allocating progress UTF-8 bytes", async () => {
    const engine = harness();
    const encode = vi.spyOn(TextEncoder.prototype, "encode");
    try {
      await expect(engine.call("hideText", {
        message: "A".repeat(MAX_TEXT_MESSAGE_BYTES + 1), password: "test-password", decoy: "Visible text",
      })).rejects.toMatchObject({ code: "size-limit-exceeded" });
      expect(encode).not.toHaveBeenCalled();
      expect(engine.messages.some((message) => message.type === "progress")).toBe(false);
    } finally {
      encode.mockRestore();
      engine.dispose();
    }
  });

  it("rejects oversized carriers before allocating progress UTF-8 bytes", async () => {
    const engine = harness();
    const encode = vi.spyOn(TextEncoder.prototype, "encode");
    try {
      await expect(engine.call("revealText", {
        text: "B".repeat(MAX_TEXT_CARRIER_CHARACTERS + 1), password: "test-password",
      })).rejects.toMatchObject({ code: "size-limit-exceeded" });
      expect(encode).not.toHaveBeenCalled();
      expect(engine.messages.some((message) => message.type === "progress")).toBe(false);
    } finally {
      encode.mockRestore();
      engine.dispose();
    }
  });

  it("retains exact codec byte validation for Unicode input below the cheap character limit", async () => {
    const engine = harness();
    const message = "ر".repeat(MAX_TEXT_MESSAGE_BYTES / 2 + 1);
    expect(message.length).toBeLessThan(MAX_TEXT_MESSAGE_BYTES);
    await expect(engine.call("hideText", { message, password: "test-password", decoy: "Visible text" }))
      .rejects.toMatchObject({ code: "size-limit-exceeded" });
    engine.dispose();
  });

  it("redacts unexpected exceptions instead of serializing passwords, content, stacks, or causes", async () => {
    const engine = harness();
    const input = fixture();
    vi.spyOn(input.cover, "arrayBuffer").mockRejectedValue(new Error("do-not-disclose-transport-content"));
    await expect(engine.call("create", input)).rejects.toMatchObject({ code: "operation-failed", message: "The local operation failed." });
    const error = engine.messages.find((message) => message.type === "error");
    expect(error?.type).toBe("error");
    if (error?.type === "error") expect(Object.keys(error.error).sort()).toEqual(["code", "message"]);
    expect(JSON.stringify(engine.messages)).not.toContain("do-not-disclose-transport-content");
    engine.dispose();
  });

  it("does not publish a stale asynchronous result after disposal", async () => {
    const engine = harness();
    const input = fixture();
    const original = await input.cover.arrayBuffer();
    let finishRead!: (buffer: ArrayBuffer) => void;
    vi.spyOn(input.cover, "arrayBuffer").mockImplementation(() => new Promise<ArrayBuffer>((resolve) => { finishRead = resolve; }));
    const pending = engine.dispatch({ version: 1, type: "request", operationId: "dispose:1", operation: "create", payload: input });
    const countBeforeDisposal = engine.messages.length;
    engine.dispose();
    finishRead(original);
    await pending;
    expect(engine.messages).toHaveLength(countBeforeDisposal);
    expect(engine.messages.some((message) => message.type === "result")).toBe(false);
  });
});
