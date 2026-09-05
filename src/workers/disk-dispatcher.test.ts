import { afterEach, describe, expect, it, vi } from "vitest";
import { zipSync } from "fflate";
import { createOperationDispatcher } from "./dispatcher";
import { nodeDiskSpace } from "../lib/vault/testing/node-disk";
import type { OperationRequest, OperationResponse } from "../lib/operations/protocol";
import { MAX_HIDDEN_FILE_BYTES } from "../lib/vault/limits";

const spaces: ReturnType<typeof nodeDiskSpace>[] = [];
afterEach(async () => { for (const space of spaces.splice(0)) await space.dispose(); });
function setup() {
  const space = nodeDiskSpace(); spaces.push(space);
  const messages: OperationResponse[] = [];
  const dispatcher = createOperationDispatcher((message, transfer) => {
    // Node openAsBlob explicitly forbids cloning filesystem-backed Blobs.
    // Test real transfers for previews/metadata, retain disk Blobs for routing
    // tests only. Native browser File cloning remains a browser QA gate.
    const hasBlob = message.type === "result" && typeof message.result === "object" && "blob" in message.result;
    messages.push(hasBlob ? message : structuredClone(message, { transfer: transfer ?? [] }));
  }, { storageFactory: async () => space });
  let sequence = 0;
  const call = async (request: Pick<OperationRequest, "operation" | "payload">) => {
    const operationId = `disk-test:${++sequence}`;
    await dispatcher.dispatch({ version: 1, type: "request", operationId, ...request } as OperationRequest);
    return messages.find((message) => message.operationId === operationId && message.type !== "progress")!;
  };
  return { space, call, messages, dispatcher };
}

describe("disk Worker routing", () => {
  it("returns metadata only, transfers previews and retains export data", async () => {
    const { call } = setup();
    const file = new File([zipSync({ "note.txt": new TextEncoder().encode("hello world") })], "source.zip");
    const opened = await call({ operation: "open", payload: { file } });
    if (opened.type !== "result" || opened.operation !== "open") throw new Error("Expected opened vault");
    expect(opened.result.entries[0]).not.toHaveProperty("data");
    const sessionId = opened.result.sessionId;
    const preview = await call({ operation: "preview", payload: { sessionId, name: "note.txt" } });
    if (preview.type !== "result" || preview.operation !== "preview") throw new Error("Expected preview");
    expect(new TextDecoder().decode(preview.result.bytes)).toBe("hello world");
    const selected = await call({ operation: "downloadSelected", payload: { sessionId, names: ["note.txt"] } });
    if (selected.type !== "result" || selected.operation !== "downloadSelected") throw new Error("Expected selected download");
    expect(await selected.result.blob.text()).toBe("hello world");
    expect(await call({ operation: "exportZip", payload: { sessionId } })).toMatchObject({ type: "result", operation: "exportZip" });
    expect(await call({ operation: "exportZip", payload: { sessionId: "stale-session" } })).toMatchObject({ type: "error" });
  });

  it("accepts larger analysis without loading the payload", async () => {
    const { call } = setup();
    const file = new File([new Uint8Array([80, 75, 3, 4])], "large.zip");
    Object.defineProperty(file, "size", { value: MAX_HIDDEN_FILE_BYTES });
    const response = await call({ operation: "analyze", payload: { file } });
    expect(response).toMatchObject({ type: "result", result: { withinProcessingLimit: true, withinMemoryLimit: false } });
  });

  it("returns a clear storage error and never a partial result when disk fills", async () => {
    const { call, space, messages } = setup();
    vi.spyOn(space, "ensureCapacity").mockRejectedValue(new DOMException("internal/private/path", "QuotaExceededError"));
    expect(await call({ operation: "create", payload: { cover: new File(["c"], "c.png"), sources: [{ file: new File(["s"], "s.txt"), path: "s.txt" }], password: "password" } })).toMatchObject({ type: "error", error: { code: "size-limit-exceeded", message: expect.stringContaining("storage is full") } });
    expect(JSON.stringify(messages)).not.toContain("internal/private/path");
    expect(space.count).toBe(0);
  });
});
