import { VaultError, type VaultErrorCode } from "../vault/errors";
import { VAULT_PROGRESS_STAGES } from "../vault/progress";
import { cleanupStorageSession } from "../vault/temp-storage";
import {
  OPERATION_PROTOCOL_VERSION,
  type OperationControls,
  type OperationName,
  type OperationPayloads,
  type OperationRequest,
  type OperationResults,
  type OperationResponse,
} from "./protocol";

/** Small transport interface permits deterministic cancellation/race tests. */
export interface OperationWorker {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent<unknown>) => void) | null;
  postMessage(message: OperationRequest): void;
  terminate(): void;
}

export interface OperationsClientOptions {
  /** Tests may provide a transport; production always uses a real module Worker. */
  workerFactory?: () => OperationWorker;
}

interface PendingOperation {
  operationId: string;
  operation: OperationName;
  resolve: (result: unknown) => void;
  reject: (error: VaultError) => void;
  controls: OperationControls;
  removeAbortListener: () => void;
}

const errorCodes: ReadonlySet<string> = new Set<VaultErrorCode>([
  "cancelled",
  "clean-file",
  "corrupt-archive",
  "invalid-format",
  "invalid-password",
  "unsupported-version",
  "unsafe-archive",
  "size-limit-exceeded",
  "file-not-found",
  "operation-failed",
]);

const progressStages: ReadonlySet<string> = new Set(VAULT_PROGRESS_STAGES);

let nextClientId = 0;

function defaultWorkerFactory(): OperationWorker {
  if (typeof Worker === "undefined") {
    throw new VaultError(
      "operation-failed",
      "This browser does not support the local processing Worker. Use a modern browser.",
    );
  }
  // The literal URL is a bundler entry point, not a network processing service.
  // No Worker is loaded until the first user-requested operation.
  return new Worker(new URL("../../workers/vault.worker.ts", import.meta.url), {
    type: "module",
    name: "polyzip-local-operations",
  });
}

function cancelledError() {
  return new VaultError("cancelled", "The operation was cancelled. Reopen the archive to continue.");
}

export function isOperationCancelled(error: unknown): boolean {
  return (
    (error instanceof VaultError && error.code === "cancelled") ||
    (typeof error === "object" && error !== null && "name" in error && error.name === "AbortError")
  );
}

/**
 * One lazy Worker and one active request per mounted workflow. Cancellation
 * terminates actual CPU work and discards every opened archive in that Worker.
 * There is intentionally no main-thread fallback.
 */
export class OperationsClient {
  private readonly workerFactory: () => OperationWorker;
  private readonly clientId = ++nextClientId;
  private sequence = 0;
  private generation = 0;
  private worker: OperationWorker | null = null;
  private pending: PendingOperation | null = null;
  private disposed = false;
  private storageSessionId: string | null = null;
  private readonly onPageHide = () => this.reset();

  constructor(options: OperationsClientOptions = {}) {
    this.workerFactory = options.workerFactory ?? defaultWorkerFactory;
  }

  get busy() {
    return this.pending !== null;
  }

  create(payload: OperationPayloads["create"], controls?: OperationControls) {
    return this.request("create", payload, controls);
  }

  analyze(file: File, controls?: OperationControls) {
    return this.request("analyze", { file }, controls);
  }

  open(payload: OperationPayloads["open"], controls?: OperationControls) {
    return this.request("open", payload, controls);
  }

  downloadSelected(payload: OperationPayloads["downloadSelected"], controls?: OperationControls) {
    return this.request("downloadSelected", payload, controls);
  }

  preview(payload: OperationPayloads["preview"], controls?: OperationControls) {
    return this.request("preview", payload, controls);
  }

  exportZip(sessionId: string, controls?: OperationControls) {
    return this.request("exportZip", { sessionId }, controls);
  }

  hideText(payload: OperationPayloads["hideText"], controls?: OperationControls) {
    return this.request("hideText", payload, controls);
  }

  revealText(payload: OperationPayloads["revealText"], controls?: OperationControls) {
    return this.request("revealText", payload, controls);
  }

  /** Also invalidates an idle opened session; the next operation starts fresh. */
  cancel() {
    this.stopWorker(cancelledError());
  }

  /** Reusable lifecycle reset, including React development-effect cleanup. */
  reset() {
    this.stopWorker(cancelledError());
  }

  /** Permanently closes this client. Create a new one after disposal. */
  dispose() {
    this.disposed = true;
    this.stopWorker(cancelledError());
  }

  private request<K extends OperationName>(
    operation: K,
    payload: OperationPayloads[K],
    controls: OperationControls = {},
  ): Promise<OperationResults[K]> {
    if (this.disposed) {
      return Promise.reject(new VaultError("operation-failed", "The local operation client is closed."));
    }
    if (controls.signal?.aborted) return Promise.reject(cancelledError());
    if (this.pending) {
      return Promise.reject(
        new VaultError("operation-failed", "Wait for the current operation or cancel it first."),
      );
    }

    let worker: OperationWorker;
    try {
      worker = this.ensureWorker();
    } catch (error) {
      return Promise.reject(
        error instanceof VaultError
          ? error
          : new VaultError("operation-failed", "The local processing Worker could not be started."),
      );
    }

    const operationId = `${this.clientId}:${++this.sequence}`;
    const request = {
      version: OPERATION_PROTOCOL_VERSION,
      type: "request",
      operationId,
      operation,
      storageSessionId: this.storageSessionId ?? undefined,
      payload,
    } as OperationRequest;

    return new Promise<OperationResults[K]>((resolve, reject) => {
      const onAbort = () => this.stopWorker(cancelledError());
      const signal = controls.signal;
      this.pending = {
        operationId,
        operation,
        resolve: (result) => resolve(result as OperationResults[K]),
        reject,
        controls,
        removeAbortListener: () => signal?.removeEventListener("abort", onAbort),
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      // Handles unusual AbortSignal implementations that abort during setup.
      if (signal?.aborted) {
        onAbort();
        return;
      }
      try {
        // File/Blob structured cloning leaves source File ownership in the UI.
        // No callbacks, AbortSignal, or browser state are sent to the Worker.
        worker.postMessage(request);
      } catch {
        this.stopWorker(new VaultError("operation-failed", "The local operation could not be sent."));
      }
    });
  }

  private ensureWorker() {
    if (this.worker) return this.worker;
    const storageSessionId = globalThis.crypto.randomUUID();
    const worker = this.workerFactory();
    this.storageSessionId = storageSessionId;
    if (typeof window !== "undefined") window.addEventListener("pagehide", this.onPageHide);
    const generation = ++this.generation;
    this.worker = worker;
    const isCurrent = () => this.worker === worker && this.generation === generation;
    worker.onmessage = (event) => {
      if (isCurrent()) this.receive(event.data);
    };
    worker.onerror = (event) => {
      if (!isCurrent()) return;
      event.preventDefault?.();
      this.stopWorker(new VaultError("operation-failed", "The local processing Worker stopped unexpectedly. Reopen the archive to continue."));
    };
    worker.onmessageerror = () => {
      if (!isCurrent()) return;
      this.stopWorker(new VaultError("operation-failed", "A local Worker response could not be read. Reopen the archive to continue."));
    };
    return worker;
  }

  private receive(value: unknown) {
    const pending = this.pending;
    if (!pending) return;
    if (!value || typeof value !== "object") {
      this.protocolFailure();
      return;
    }
    const response = value as Partial<OperationResponse>;
    if (typeof response.operationId !== "string") {
      this.protocolFailure();
      return;
    }
    if (response.operationId !== pending.operationId) return;
    if (response.version !== OPERATION_PROTOCOL_VERSION || response.operation !== pending.operation) {
      this.protocolFailure();
      return;
    }

    if (response.type === "progress") {
      const progress = response.progress;
      if (
        !progress ||
        !progressStages.has(progress.stage) ||
        (progress.phase !== undefined && progress.phase !== "started" && progress.phase !== "completed") ||
        !Number.isSafeInteger(progress.processedBytes) ||
        !Number.isSafeInteger(progress.totalBytes) ||
        progress.processedBytes < 0 ||
        progress.totalBytes < 0 ||
        progress.processedBytes > progress.totalBytes
      ) {
        this.protocolFailure();
        return;
      }
      try {
        pending.controls.onProgress?.({ ...progress, operationId: pending.operationId });
      } catch {
        this.stopWorker(new VaultError("operation-failed", "The operation progress listener failed."));
      }
      return;
    }

    if (response.type === "result" && "result" in response) {
      this.pending = null;
      pending.removeAbortListener();
      pending.resolve(response.result);
      return;
    }

    if (
      response.type === "error" &&
      response.error &&
      errorCodes.has(response.error.code) &&
      typeof response.error.message === "string"
    ) {
      this.pending = null;
      pending.removeAbortListener();
      pending.reject(new VaultError(response.error.code, response.error.message));
      return;
    }
    this.protocolFailure();
  }

  private protocolFailure() {
    this.stopWorker(new VaultError("operation-failed", "The local Worker returned an invalid response. Reopen the archive to continue."));
  }

  private stopWorker(error: VaultError) {
    const worker = this.worker;
    const storageSessionId = this.storageSessionId;
    this.storageSessionId = null;
    if (typeof window !== "undefined") window.removeEventListener("pagehide", this.onPageHide);
    this.worker = null;
    this.generation += 1;
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
    }
    // Worker termination releases the exclusive storage lock/handles. Cleanup
    // waits for that lock; it never races another live tab's temporary files.
    if (storageSessionId) void cleanupStorageSession(storageSessionId);
    const pending = this.pending;
    this.pending = null;
    if (pending) {
      pending.removeAbortListener();
      pending.reject(error);
    }
  }
}

export function createOperationsClient(options?: OperationsClientOptions) {
  return new OperationsClient(options);
}
