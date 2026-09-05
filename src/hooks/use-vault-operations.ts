"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  createOperationsClient,
  isOperationCancelled,
  type OperationControls,
  type OperationsClient,
} from "@/lib/operations";
import type { VaultProgress } from "@/lib/vault/browser-vault";
import { appendOperationProgress, interruptOperationLog, type OperationLogEntry } from "@/lib/operation-log";

interface VaultOperationsOptions {
  /** Presentation time only: real work starts immediately and errors never wait. */
  minimumDurationMs?: number;
}

function waitForPresentation(durationMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();

  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, Math.ceil(durationMs));
    signal.addEventListener("abort", finish, { once: true });
  });
}

/** Route-scoped, lazy Worker lifetime. No work or Worker is created during SSR. */
export function useVaultOperations({ minimumDurationMs = 0 }: VaultOperationsOptions = {}) {
  const client = useRef<OperationsClient | null>(null);
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [progress, setProgress] = useState<VaultProgress | null>(null);
  const [steps, setSteps] = useState<OperationLogEntry[]>([]);
  const clearSteps = useCallback(() => setSteps([]), []);
  const presentationDuration = Number.isFinite(minimumDurationMs) ? Math.max(0, minimumDurationMs) : 0;

  useEffect(() => () => {
    const pending = active.current;
    active.current = null;
    pending?.abort();
    client.current?.dispose();
    // StrictMode replays effect setup: a later event must get a fresh client.
    client.current = null;
  }, []);

  const cancel = useCallback(() => {
    const pending = active.current;
    active.current = null;
    pending?.abort();
    // Also discards an idle opened archive and its plaintext buffers.
    client.current?.reset();
    setBusy(false);
    setFinishing(false);
    setProgress(null);
    setSteps((current) => interruptOperationLog(current, "cancelled"));
  }, []);

  const run = useCallback(async <T,>(
    operation: (client: OperationsClient, controls: OperationControls) => Promise<T>,
    initialProgress: VaultProgress | null = null,
  ): Promise<T | undefined> => {
    // Guard synchronously, including double clicks before React renders busy.
    if (active.current) return undefined;
    const controller = new AbortController();
    const startedAt = performance.now();
    let workSettled = false;
    active.current = controller;
    const isCurrent = () => active.current === controller && !controller.signal.aborted;
    setBusy(true);
    setFinishing(false);
    setProgress(initialProgress);
    setSteps([]);

    try {
      client.current ??= createOperationsClient();
      const value = await operation(client.current, {
        signal: controller.signal,
        onProgress: (next) => {
          if (isCurrent() && !workSettled) {
            const elapsedMs = performance.now() - startedAt;
            setProgress(next);
            setSteps((current) => appendOperationProgress(current, next, elapsedMs));
          }
        },
      });
      workSettled = true;
      if (!isCurrent()) return undefined;
      const remaining = presentationDuration - (performance.now() - startedAt);
      if (remaining > 0) {
        // The result is real and ready; this is only the requested terminal sequence.
        // Keep the same controller so close/reset/unmount can discard it safely.
        setFinishing(true);
        await waitForPresentation(remaining, controller.signal);
      }
      return isCurrent() ? value : undefined;
    } catch (error) {
      // A cancelled/replaced/unmounted operation must never update its old UI.
      if (!isCurrent() || isOperationCancelled(error)) return undefined;
      setSteps((current) => interruptOperationLog(current, "failed"));
      throw error;
    } finally {
      if (isCurrent()) {
        active.current = null;
        setBusy(false);
        setFinishing(false);
      }
    }
  }, [presentationDuration]);

  return { run, cancel, reset: cancel, busy, finishing, progress, steps, clearSteps };
}
