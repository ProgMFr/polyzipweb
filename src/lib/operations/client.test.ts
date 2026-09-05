import { describe, expect, it, vi } from "vitest";

import { VaultError } from "../vault/errors";
import { createOperationsClient, isOperationCancelled, type OperationWorker } from "./client";
import { OPERATION_PROTOCOL_VERSION, type OperationRequest } from "./protocol";

class FakeWorker implements OperationWorker {
  onmessage: OperationWorker["onmessage"] = null;
  onerror: OperationWorker["onerror"] = null;
  onmessageerror: OperationWorker["onmessageerror"] = null;
  requests: OperationRequest[] = [];
  postMessage = vi.fn((request: OperationRequest) => { this.requests.push(request); });
  terminate = vi.fn();

  emit(data: unknown) {
    this.onmessage?.({ data } as MessageEvent<unknown>);
  }

  reply(type: "result" | "progress" | "error", value: unknown, request = this.requests.at(-1)!) {
    this.emit({
      version: OPERATION_PROTOCOL_VERSION,
      type,
      operationId: request.operationId,
      operation: request.operation,
      [type === "progress" ? "progress" : type === "error" ? "error" : "result"]: value,
    });
  }
}

function setup() {
  const workers: FakeWorker[] = [];
  const workerFactory = vi.fn(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  });
  return { client: createOperationsClient({ workerFactory }), workers, workerFactory };
}

const file = new File(["cover"], "cover.txt");
const analysis = {
  fileName: file.name,
  fileSize: file.size,
  format: "clean",
  encrypted: false,
  payloadOffset: 0,
  payloadLength: 0,
  plainZipLength: 0,
  kdfIterations: 0,
  withinMemoryLimit: true,
};

describe("local operation client", () => {
  it("starts a Worker lazily and sends no callbacks or AbortSignal through the protocol", async () => {
    const { client, workers, workerFactory } = setup();
    expect(workerFactory).not.toHaveBeenCalled();
    const onProgress = vi.fn();
    const controller = new AbortController();
    const operation = client.analyze(file, { onProgress, signal: controller.signal });
    expect(workerFactory).toHaveBeenCalledTimes(1);
    const worker = workers[0];
    expect(worker.requests[0]).toMatchObject({
      version: 1, type: "request", operation: "analyze", payload: { file },
    });
    expect(Object.keys(worker.requests[0])).toEqual(["version", "type", "operationId", "operation", "storageSessionId", "payload"]);
    expect(worker.requests[0].storageSessionId).toMatch(/^[a-f0-9-]{36}$/);
    worker.reply("progress", { stage: "reading", processedBytes: 1, totalBytes: 4 });
    expect(onProgress).toHaveBeenCalledWith({
      operationId: worker.requests[0].operationId, stage: "reading", processedBytes: 1, totalBytes: 4,
    });
    worker.reply("result", analysis);
    await expect(operation).resolves.toEqual(analysis);
    expect(client.busy).toBe(false);
    controller.abort();
    expect(worker.terminate).not.toHaveBeenCalled();
    client.dispose();
  });

  it("rejects simultaneous requests without replacing the operation in progress", async () => {
    const { client, workers } = setup();
    const first = client.analyze(file);
    await expect(client.analyze(file)).rejects.toMatchObject({ code: "operation-failed" });
    expect(workers).toHaveLength(1);
    expect(workers[0].requests).toHaveLength(1);
    workers[0].reply("result", analysis);
    await expect(first).resolves.toEqual(analysis);
    client.dispose();
  });

  it("does not start work for an already-aborted signal", async () => {
    const { client, workerFactory } = setup();
    const controller = new AbortController();
    controller.abort();
    await expect(client.analyze(file, { signal: controller.signal })).rejects.toMatchObject({ code: "cancelled" });
    expect(workerFactory).not.toHaveBeenCalled();
    client.dispose();
  });

  it("aborting terminates CPU work, rejects immediately, and ignores old-generation results", async () => {
    const { client, workers } = setup();
    const controller = new AbortController();
    const oldProgress = vi.fn();
    const oldOperation = client.analyze(file, { signal: controller.signal, onProgress: oldProgress });
    const rejection = expect(oldOperation).rejects.toMatchObject({ code: "cancelled" });
    const oldWorker = workers[0];
    const oldHandler = oldWorker.onmessage!;
    const oldRequest = oldWorker.requests[0];
    controller.abort();
    await rejection;
    expect(oldWorker.terminate).toHaveBeenCalledTimes(1);
    expect(client.busy).toBe(false);

    const nextProgress = vi.fn();
    const nextOperation = client.analyze(file, { onProgress: nextProgress });
    const nextWorker = workers[1];
    expect(nextWorker.requests[0].operationId).not.toBe(oldRequest.operationId);
    oldHandler({ data: {
      version: 1, type: "result", operation: oldRequest.operation,
      operationId: oldRequest.operationId, result: { ...analysis, fileName: "stale" },
    } } as MessageEvent);
    oldHandler({ data: {
      version: 1, type: "progress", operation: oldRequest.operation,
      operationId: oldRequest.operationId, progress: { stage: "completed", processedBytes: 4, totalBytes: 4 },
    } } as MessageEvent);
    expect(oldProgress).not.toHaveBeenCalled();
    expect(nextProgress).not.toHaveBeenCalled();
    expect(client.busy).toBe(true);
    nextWorker.reply("result", analysis);
    await expect(nextOperation).resolves.toEqual(analysis);
    client.dispose();
  });

  it("ignores mismatched request IDs within one generation", async () => {
    const { client, workers } = setup();
    const onProgress = vi.fn();
    const operation = client.analyze(file, { onProgress });
    const worker = workers[0];
    worker.reply("progress", { stage: "completed", processedBytes: 4, totalBytes: 4 }, {
      ...worker.requests[0], operationId: "older-request",
    });
    expect(onProgress).not.toHaveBeenCalled();
    expect(client.busy).toBe(true);
    worker.reply("result", analysis);
    await expect(operation).resolves.toEqual(analysis);
    client.dispose();
  });

  it("reconstitutes deliberate domain errors without serializing a cause or stack", async () => {
    const { client, workers } = setup();
    const operation = client.open({ file, password: "test-password" });
    workers[0].reply("error", { code: "invalid-password", message: "Incorrect password or damaged vault." });
    await expect(operation).rejects.toMatchObject({ name: "VaultError", code: "invalid-password" });
    expect(workers[0].terminate).not.toHaveBeenCalled();
    const retry = client.analyze(file);
    workers[0].reply("result", analysis);
    await expect(retry).resolves.toEqual(analysis);
    client.dispose();
  });

  it.each(["onerror", "onmessageerror"] as const)("handles %s by terminating and permits a fresh Worker", async (eventName) => {
    const { client, workers } = setup();
    const operation = client.analyze(file);
    const rejection = expect(operation).rejects.toMatchObject({ code: "operation-failed" });
    const preventDefault = vi.fn();
    if (eventName === "onerror") workers[0].onerror?.({ preventDefault } as unknown as ErrorEvent);
    else workers[0].onmessageerror?.({ data: null } as MessageEvent);
    await rejection;
    expect(workers[0].terminate).toHaveBeenCalledTimes(1);
    const retry = client.analyze(file);
    workers[1].reply("result", analysis);
    await expect(retry).resolves.toEqual(analysis);
    client.dispose();
  });

  it("fails malformed active progress instead of leaving a hanging operation", async () => {
    const { client, workers } = setup();
    const operation = client.analyze(file);
    workers[0].reply("progress", { stage: "reading", processedBytes: 9, totalBytes: 4 });
    await expect(operation).rejects.toMatchObject({ code: "operation-failed" });
    expect(workers[0].terminate).toHaveBeenCalledTimes(1);
    client.dispose();
  });

  it("rejects a protocol version mismatch on an active request", async () => {
    const { client, workers } = setup();
    const operation = client.analyze(file);
    workers[0].emit({ ...workers[0].requests[0], version: 2, type: "result", result: analysis });
    await expect(operation).rejects.toMatchObject({ code: "operation-failed" });
    client.dispose();
  });

  it("rejects a missing request ID instead of waiting forever for a malformed response", async () => {
    const { client, workers } = setup();
    const operation = client.analyze(file);
    workers[0].emit({ version: 1, type: "result", operation: "analyze", result: analysis });
    await expect(operation).rejects.toMatchObject({ code: "operation-failed" });
    expect(workers[0].terminate).toHaveBeenCalledTimes(1);
    client.dispose();
  });

  it("does not silently run the domain on the main thread when a Worker cannot start", async () => {
    const client = createOperationsClient({ workerFactory: () => { throw new Error("Worker blocked"); } });
    await expect(client.analyze(file)).rejects.toMatchObject({
      code: "operation-failed", message: "The local processing Worker could not be started.",
    });
    expect(client.busy).toBe(false);
    client.dispose();
  });

  it("handles a structured-clone send failure and releases the Worker", async () => {
    const worker = new FakeWorker();
    worker.postMessage.mockImplementationOnce(() => { throw new Error("private transport details"); });
    const client = createOperationsClient({ workerFactory: () => worker });
    await expect(client.analyze(file)).rejects.toMatchObject({
      code: "operation-failed", message: "The local operation could not be sent.",
    });
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(client.busy).toBe(false);
    client.dispose();
  });

  it("reset discards idle sessions but is reusable; dispose is final and idempotent", async () => {
    const { client, workers } = setup();
    const first = client.analyze(file);
    workers[0].reply("result", analysis);
    await first;
    client.reset();
    expect(workers[0].terminate).toHaveBeenCalledTimes(1);
    const second = client.analyze(file);
    const rejection = expect(second).rejects.toMatchObject({ code: "cancelled" });
    client.dispose();
    client.dispose();
    await rejection;
    expect(workers[1].terminate).toHaveBeenCalledTimes(1);
    await expect(client.analyze(file)).rejects.toMatchObject({ code: "operation-failed" });
    expect(workers).toHaveLength(2);
  });

  it("identifies cancellation without classifying unrelated failures", () => {
    expect(isOperationCancelled(new VaultError("cancelled", "Cancelled"))).toBe(true);
    expect(isOperationCancelled(new DOMException("Aborted", "AbortError"))).toBe(true);
    expect(isOperationCancelled(new VaultError("operation-failed", "Failure"))).toBe(false);
  });
});
