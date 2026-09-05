// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createOperationsClient, type OperationControls, type OperationsClient } from "@/lib/operations";
import { TERMINAL_MINIMUM_DURATION_MS } from "@/lib/terminal-presentation";
import type { VaultProgress } from "@/lib/vault/browser-vault";
import { VaultError } from "@/lib/vault/errors";
import { useVaultOperations } from "./use-vault-operations";

vi.mock("@/lib/operations", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/operations")>();
  return { ...actual, createOperationsClient: vi.fn() };
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function fakeClient() {
  return { reset: vi.fn(), dispose: vi.fn() };
}

let clients: ReturnType<typeof fakeClient>[];
const initial: VaultProgress = { stage: "reading", processedBytes: 0, totalBytes: 10 };

beforeEach(() => {
  clients = [];
  vi.mocked(createOperationsClient).mockReset().mockImplementation(() => {
    const client = fakeClient();
    clients.push(client);
    return client as unknown as OperationsClient;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("useVaultOperations terminal minimum duration", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance", "Date"] });
  });

  function useTerminalOperations() {
    return useVaultOperations({ minimumDurationMs: TERMINAL_MINIMUM_DURATION_MS });
  }

  it("starts work immediately and retains its real progress and guard for only the remaining five-second window", async () => {
    const { result } = renderHook(useTerminalOperations);
    const gate = deferred<string>();
    let controls!: OperationControls;
    const operation = vi.fn((_client: OperationsClient, next: OperationControls) => {
      controls = next;
      return gate.promise;
    });
    let pending!: Promise<string | undefined>;
    act(() => { pending = result.current.run(operation, initial); });
    expect(operation).toHaveBeenCalledTimes(1);
    expect(result.current.busy).toBe(true);
    expect(result.current.finishing).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    const actual = { operationId: "completed-worker", stage: "completed" as const, processedBytes: 10, totalBytes: 10 };
    await act(async () => {
      controls.onProgress?.(actual);
      gate.resolve("ready result");
    });
    expect(result.current.busy).toBe(true);
    expect(result.current.finishing).toBe(true);
    expect(result.current.progress).toEqual(actual);
    expect(vi.getTimerCount()).toBe(1);
    expect(result.current.steps).toHaveLength(1);
    expect(result.current.steps[0]).toMatchObject({ stage: "completed", status: "done", startedMs: 2_000 });
    const competing = vi.fn(async () => "not allowed");
    await expect(result.current.run(competing)).resolves.toBeUndefined();
    expect(competing).not.toHaveBeenCalled();
    act(() => { controls.onProgress?.({ ...initial, operationId: "completed-worker" }); });
    expect(result.current.progress).toEqual(actual);
    expect(result.current.steps).toHaveLength(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(2_999); });
    expect(result.current.busy).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await expect(pending).resolves.toBe("ready result");
    });
    expect(performance.now()).toBe(5_000);
    expect(result.current.busy).toBe(false);
    expect(result.current.finishing).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("continues real work beyond five seconds and adds no completion delay", async () => {
    const { result } = renderHook(useTerminalOperations);
    const gate = deferred<string>();
    let pending!: Promise<string | undefined>;
    act(() => { pending = result.current.run(() => gate.promise); });
    await act(async () => { await vi.advanceTimersByTimeAsync(8_000); });
    expect(result.current.busy).toBe(true);
    expect(result.current.finishing).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => {
      gate.resolve("long operation complete");
      await expect(pending).resolves.toBe("long operation complete");
    });
    expect(performance.now()).toBe(8_000);
    expect(result.current.busy).toBe(false);
    expect(result.current.finishing).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not delay current failures and permits an immediate retry", async () => {
    const { result } = renderHook(useTerminalOperations);
    const failure = new Error("real worker failure");
    await act(async () => {
      await expect(result.current.run(async () => { throw failure; })).rejects.toBe(failure);
    });
    expect(result.current.busy).toBe(false);
    expect(result.current.finishing).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    let retry!: Promise<string | undefined>;
    await act(async () => { retry = result.current.run(async () => "retry result"); });
    expect(result.current.finishing).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
      await expect(retry).resolves.toBe("retry result");
    });
  });

  it.each([
    new VaultError("cancelled", "Cancelled"),
    new DOMException("Aborted", "AbortError"),
  ])("does not delay a worker cancellation failure", async (failure) => {
    const { result } = renderHook(useTerminalOperations);
    await act(async () => {
      await expect(result.current.run(async () => { throw failure; })).resolves.toBeUndefined();
    });
    expect(result.current.busy).toBe(false);
    expect(result.current.finishing).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["cancel", "reset"] as const)("%s during the completion hold immediately discards the result and timer", async (action) => {
    const { result } = renderHook(useTerminalOperations);
    let controls!: OperationControls;
    let pending!: Promise<string | undefined>;
    await act(async () => {
      pending = result.current.run(async (_client, next) => { controls = next; return "held result"; }, initial);
    });
    expect(result.current.finishing).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
      result.current[action]();
      await expect(pending).resolves.toBeUndefined();
    });
    expect(controls.signal?.aborted).toBe(true);
    expect(clients[0].reset).toHaveBeenCalledTimes(1);
    expect(result.current.busy).toBe(false);
    expect(result.current.finishing).toBe(false);
    expect(result.current.progress).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not let a cancelled completion hold alter its replacement operation", async () => {
    const { result } = renderHook(useTerminalOperations);
    let old!: Promise<string | undefined>;
    await act(async () => { old = result.current.run(async () => "old result"); });
    expect(result.current.finishing).toBe(true);
    const gate = deferred<string>();
    let replacement!: Promise<string | undefined>;
    await act(async () => {
      result.current.cancel();
      replacement = result.current.run(() => gate.promise, initial);
      await expect(old).resolves.toBeUndefined();
    });
    expect(result.current.busy).toBe(true);
    expect(result.current.finishing).toBe(false);
    expect(result.current.progress).toEqual(initial);
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
      gate.resolve("replacement result");
    });
    expect(result.current.finishing).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_500);
      await expect(replacement).resolves.toBe("replacement result");
    });
    expect(result.current.busy).toBe(false);
    expect(result.current.finishing).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("unmount during the hold aborts the signal, releases the timer and suppresses the result", async () => {
    const { result, unmount } = renderHook(useTerminalOperations);
    let controls!: OperationControls;
    let pending!: Promise<string | undefined>;
    await act(async () => {
      pending = result.current.run(async (_client, next) => { controls = next; return "discard me"; });
    });
    expect(result.current.finishing).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    await expect(pending).resolves.toBeUndefined();
    expect(controls.signal?.aborted).toBe(true);
    expect(clients[0].dispose).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps only the surviving StrictMode result and completion timer", async () => {
    const flights: Promise<string | undefined>[] = [];
    const operation = vi.fn(async () => "strict result");
    const { result, unmount } = renderHook(() => {
      const operations = useTerminalOperations();
      const { run } = operations;
      useEffect(() => { flights.push(run(operation)); }, [run]);
      return operations;
    }, { reactStrictMode: true });
    await act(async () => { await expect(flights[0]).resolves.toBeUndefined(); });
    expect(operation).toHaveBeenCalledTimes(2);
    expect(createOperationsClient).toHaveBeenCalledTimes(2);
    expect(clients[0].dispose).toHaveBeenCalledTimes(1);
    expect(result.current.busy).toBe(true);
    expect(result.current.finishing).toBe(true);
    expect(vi.getTimerCount()).toBe(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
      await expect(flights[1]).resolves.toBe("strict result");
    });
    expect(result.current.busy).toBe(false);
    expect(result.current.finishing).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    unmount();
    expect(clients[1].dispose).toHaveBeenCalledTimes(1);
  });

  it("uses monotonic elapsed time instead of wall-clock changes", async () => {
    const { result } = renderHook(useTerminalOperations);
    const gate = deferred<string>();
    let pending!: Promise<string | undefined>;
    act(() => { pending = result.current.run(() => gate.promise); });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000);
      vi.setSystemTime(new Date("2035-01-01T00:00:00Z"));
      gate.resolve("clock-safe result");
    });
    expect(result.current.finishing).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
      await expect(pending).resolves.toBe("clock-safe result");
    });
    expect(performance.now()).toBe(5_000);
    expect(result.current.busy).toBe(false);
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])("ignores an invalid minimum duration of %s", async (minimumDurationMs) => {
    const { result } = renderHook(() => useVaultOperations({ minimumDurationMs }));
    await act(async () => {
      await expect(result.current.run(async () => "immediate result")).resolves.toBe("immediate result");
    });
    expect(result.current.busy).toBe(false);
    expect(result.current.finishing).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("useVaultOperations", () => {
  it("creates no client on mount/rerender and reuses one lazily for settled operations", async () => {
    const { result, rerender } = renderHook(() => useVaultOperations());
    expect(result.current.busy).toBe(false);
    expect(result.current.progress).toBeNull();
    rerender();
    expect(createOperationsClient).not.toHaveBeenCalled();
    const seen: OperationsClient[] = [];
    let first!: Promise<string | undefined>;
    await act(async () => {
      first = result.current.run(async (client) => { seen.push(client); return "first"; });
      await first;
    });
    let second!: Promise<string | undefined>;
    await act(async () => {
      second = result.current.run(async (client) => { seen.push(client); return "second"; });
      await second;
    });
    await expect(first).resolves.toBe("first");
    await expect(second).resolves.toBe("second");
    expect(createOperationsClient).toHaveBeenCalledTimes(1);
    expect(seen[0]).toBe(seen[1]);
    expect(result.current.busy).toBe(false);
  });

  it("blocks a concurrent call synchronously before busy can rerender", async () => {
    const { result } = renderHook(() => useVaultOperations());
    const gate = deferred<string>();
    const firstOperation = vi.fn(() => gate.promise);
    const competingOperation = vi.fn(async () => "must not run");
    let first!: Promise<string | undefined>;
    let competing!: Promise<string | undefined>;
    act(() => {
      first = result.current.run(firstOperation, initial);
      competing = result.current.run(competingOperation, { stage: "completed", processedBytes: 10, totalBytes: 10 });
    });
    await expect(competing).resolves.toBeUndefined();
    expect(firstOperation).toHaveBeenCalledTimes(1);
    expect(competingOperation).not.toHaveBeenCalled();
    expect(result.current.busy).toBe(true);
    expect(result.current.progress).toEqual(initial);
    await act(async () => { gate.resolve("created"); await first; });
    await expect(first).resolves.toBe("created");
    expect(result.current.busy).toBe(false);
  });

  it("passes an AbortSignal and exposes initial and current operation progress", async () => {
    const { result } = renderHook(() => useVaultOperations());
    const gate = deferred<string>();
    let controls!: OperationControls;
    let pending!: Promise<string | undefined>;
    act(() => {
      pending = result.current.run((_client, next) => { controls = next; return gate.promise; }, initial);
    });
    expect(controls.signal).toBeInstanceOf(AbortSignal);
    expect(controls.signal?.aborted).toBe(false);
    expect(result.current.busy).toBe(true);
    expect(result.current.progress).toEqual(initial);
    const next = { operationId: "test:1", stage: "compressing" as const, processedBytes: 4, totalBytes: 10 };
    act(() => { controls.onProgress?.(next); });
    expect(result.current.progress).toEqual(next);
    await act(async () => { gate.resolve("done"); await pending; });
    expect(result.current.busy).toBe(false);
    expect(result.current.progress).toEqual(next);
  });

  it.each(["cancel", "reset"] as const)("%s aborts work, clears visible state, and ignores a late result/progress", async (action) => {
    const { result } = renderHook(() => useVaultOperations());
    const gate = deferred<string>();
    let controls!: OperationControls;
    let pending!: Promise<string | undefined>;
    act(() => {
      pending = result.current.run((_client, next) => { controls = next; return gate.promise; }, initial);
    });
    act(() => { result.current[action](); });
    expect(controls.signal?.aborted).toBe(true);
    expect(clients[0].reset).toHaveBeenCalledTimes(1);
    expect(result.current.busy).toBe(false);
    expect(result.current.progress).toBeNull();
    act(() => { controls.onProgress?.({ operationId: "old:1", stage: "completed", processedBytes: 10, totalBytes: 10 }); });
    expect(result.current.progress).toBeNull();
    await act(async () => { gate.resolve("stale result"); await pending; });
    await expect(pending).resolves.toBeUndefined();
    expect(result.current.busy).toBe(false);
  });

  it.each(["result", "error"] as const)("does not let a stale %s or progress replace a newer operation", async (outcome) => {
    const { result } = renderHook(() => useVaultOperations());
    const oldGate = deferred<string>();
    const currentGate = deferred<string>();
    let oldControls!: OperationControls;
    let currentControls!: OperationControls;
    let oldPromise!: Promise<string | undefined>;
    let currentPromise!: Promise<string | undefined>;
    act(() => {
      oldPromise = result.current.run((_client, controls) => { oldControls = controls; return oldGate.promise; }, initial);
    });
    act(() => {
      result.current.reset();
      currentPromise = result.current.run((_client, controls) => { currentControls = controls; return currentGate.promise; });
    });
    const currentProgress = { operationId: "new:1", stage: "encrypting" as const, processedBytes: 0, totalBytes: 20 };
    act(() => {
      currentControls.onProgress?.(currentProgress);
      oldControls.onProgress?.({ operationId: "old:1", stage: "completed", processedBytes: 10, totalBytes: 10 });
    });
    await act(async () => {
      if (outcome === "error") oldGate.reject(new Error("stale failure"));
      else oldGate.resolve("stale success");
      await expect(oldPromise).resolves.toBeUndefined();
    });
    expect(result.current.busy).toBe(true);
    expect(result.current.progress).toEqual(currentProgress);
    expect(createOperationsClient).toHaveBeenCalledTimes(1);
    await act(async () => { currentGate.resolve("current success"); await currentPromise; });
    await expect(currentPromise).resolves.toBe("current success");
    expect(result.current.busy).toBe(false);
  });

  it("disposes on unmount and discards late success without creating another client", async () => {
    const { result, unmount } = renderHook(() => useVaultOperations());
    const gate = deferred<string>();
    let controls!: OperationControls;
    let pending!: Promise<string | undefined>;
    act(() => { pending = result.current.run((_client, next) => { controls = next; return gate.promise; }); });
    unmount();
    expect(controls.signal?.aborted).toBe(true);
    expect(clients[0].dispose).toHaveBeenCalledTimes(1);
    controls.onProgress?.({ operationId: "late:1", stage: "completed", processedBytes: 1, totalBytes: 1 });
    gate.resolve("late success");
    await expect(pending).resolves.toBeUndefined();
    expect(createOperationsClient).toHaveBeenCalledTimes(1);
  });

  it("discards a late error after unmount", async () => {
    const { result, unmount } = renderHook(() => useVaultOperations());
    const gate = deferred<string>();
    let pending!: Promise<string | undefined>;
    act(() => { pending = result.current.run(() => gate.promise); });
    unmount();
    gate.reject(new Error("late error"));
    await expect(pending).resolves.toBeUndefined();
    expect(clients[0].dispose).toHaveBeenCalledTimes(1);
  });

  it("propagates a current error and releases the concurrency guard for retry", async () => {
    const { result } = renderHook(() => useVaultOperations());
    const gate = deferred<string>();
    const failure = new VaultError("invalid-password", "Wrong test password");
    let pending!: Promise<string | undefined>;
    act(() => { pending = result.current.run(() => gate.promise, initial); });
    await act(async () => { gate.reject(failure); await expect(pending).rejects.toBe(failure); });
    expect(result.current.busy).toBe(false);
    await act(async () => {
      await expect(result.current.run(async () => "retry succeeded")).resolves.toBe("retry succeeded");
    });
    expect(createOperationsClient).toHaveBeenCalledTimes(1);
  });

  it.each([
    new VaultError("cancelled", "Cancelled"),
    new DOMException("Aborted", "AbortError"),
  ])("treats a current cancellation failure as undefined", async (error) => {
    const { result } = renderHook(() => useVaultOperations());
    await act(async () => {
      await expect(result.current.run(async () => { throw error; })).resolves.toBeUndefined();
    });
    expect(result.current.busy).toBe(false);
  });

  it("propagates client-start failure without leaving the hook busy", async () => {
    const { result } = renderHook(() => useVaultOperations());
    const failure = new Error("Worker unavailable");
    vi.mocked(createOperationsClient).mockImplementationOnce(() => { throw failure; });
    const operation = vi.fn(async () => "unused");
    await act(async () => {
      await expect(result.current.run(operation)).rejects.toBe(failure);
    });
    expect(operation).not.toHaveBeenCalled();
    expect(result.current.busy).toBe(false);
    await act(async () => { await expect(result.current.run(async () => "retry")).resolves.toBe("retry"); });
  });

  it("creates a fresh client after StrictMode cleans up an operation started during effect setup", async () => {
    const firstGate = deferred<string>();
    const secondGate = deferred<string>();
    const gates = [firstGate, secondGate];
    const flights: Promise<string | undefined>[] = [];
    const controls: OperationControls[] = [];
    const operation = vi.fn((_client: OperationsClient, next: OperationControls) => {
      const gate = gates[controls.length];
      controls.push(next);
      return gate.promise;
    });
    const { result, unmount } = renderHook(() => {
      const operations = useVaultOperations();
      const { run } = operations;
      useEffect(() => { flights.push(run(operation, initial)); }, [run]);
      return operations;
    }, { reactStrictMode: true });
    expect(operation).toHaveBeenCalledTimes(2);
    expect(createOperationsClient).toHaveBeenCalledTimes(2);
    expect(clients[0].dispose).toHaveBeenCalledTimes(1);
    expect(clients[1].dispose).not.toHaveBeenCalled();
    expect(controls[0].signal?.aborted).toBe(true);
    expect(controls[1].signal?.aborted).toBe(false);
    await act(async () => { firstGate.resolve("discarded StrictMode flight"); await flights[0]; });
    await expect(flights[0]).resolves.toBeUndefined();
    expect(result.current.busy).toBe(true);
    await act(async () => { secondGate.resolve("fresh client result"); await flights[1]; });
    await expect(flights[1]).resolves.toBe("fresh client result");
    expect(result.current.busy).toBe(false);
    await act(async () => { await expect(result.current.run(async () => "reuse")).resolves.toBe("reuse"); });
    expect(createOperationsClient).toHaveBeenCalledTimes(2);
    unmount();
    expect(clients[1].dispose).toHaveBeenCalledTimes(1);
  });
});
