import type { HideTextOptions, RevealTextOptions } from "../text-vault";
import type {
  CreateVaultOptions,
  CreateVaultResult,
  OpenVaultOptions,
  VaultAnalysis,
  VaultProgress,
} from "../vault/browser-vault";
import type { VaultErrorCode } from "../vault/errors";

export const OPERATION_PROTOCOL_VERSION = 1;
export const MAX_TEXT_PREVIEW_BYTES = 64 * 1024;
export const MAX_RASTER_PREVIEW_BYTES = 8 * 1024 * 1024;

/** Deliberately excludes inflated data and the retained ZIP buffer. */
export interface ArchiveEntryMetadata {
  name: string;
  size: number;
  compressedSize: number;
  isDirectory: boolean;
}

export interface OpenedVaultMetadata {
  sessionId: string;
  analysis: VaultAnalysis;
  entries: ArchiveEntryMetadata[];
}

export interface OperationDownload {
  blob: Blob;
  fileName: string;
}

export interface DownloadSelectedOptions {
  sessionId: string;
  names: readonly string[];
  /** Used for a multi-entry ZIP; a single file retains its own basename. */
  fileName?: string;
}

export interface PreviewOptions {
  sessionId: string;
  name: string;
  /** Text pages are bounded at 64 KiB; raster files must fit within 8 MiB. */
  kind?: "text" | "raster";
  offset?: number;
  maxBytes?: number;
}

export interface OperationPreview {
  /** An owned copy, transferred without detaching the Worker session's data. */
  bytes: Uint8Array<ArrayBuffer>;
  offset: number;
  totalBytes: number;
  truncated: boolean;
  nextOffset: number | null;
}

export interface OperationProgress extends VaultProgress {
  operationId: string;
}

export interface OperationControls {
  signal?: AbortSignal;
  onProgress?: (progress: OperationProgress) => void;
}

export interface OperationPayloads {
  create: Omit<CreateVaultOptions, "onProgress">;
  analyze: { file: File };
  open: Omit<OpenVaultOptions, "onProgress">;
  downloadSelected: DownloadSelectedOptions;
  preview: PreviewOptions;
  exportZip: { sessionId: string };
  hideText: HideTextOptions;
  revealText: RevealTextOptions;
}

export interface OperationResults {
  create: CreateVaultResult;
  analyze: VaultAnalysis;
  open: OpenedVaultMetadata;
  downloadSelected: OperationDownload;
  preview: OperationPreview;
  exportZip: OperationDownload;
  hideText: string;
  revealText: string;
}

export type OperationName = keyof OperationPayloads;

export type OperationRequestFor<K extends OperationName> = {
  version: typeof OPERATION_PROTOCOL_VERSION;
  type: "request";
  operationId: string;
  operation: K;
  /** Unique Worker lifetime; used only for namespaced temporary disk cleanup. */
  storageSessionId?: string;
  payload: OperationPayloads[K];
};

export type OperationRequest = {
  [K in OperationName]: OperationRequestFor<K>;
}[OperationName];

export type OperationResultMessage = {
  [K in OperationName]: {
    version: typeof OPERATION_PROTOCOL_VERSION;
    type: "result";
    operationId: string;
    operation: K;
    result: OperationResults[K];
  };
}[OperationName];

export interface OperationProgressMessage {
  version: typeof OPERATION_PROTOCOL_VERSION;
  type: "progress";
  operationId: string;
  operation: OperationName;
  progress: VaultProgress;
}

export interface OperationErrorMessage {
  version: typeof OPERATION_PROTOCOL_VERSION;
  type: "error";
  operationId: string;
  operation: OperationName;
  /** No stack, cause, password, source bytes, or hidden text crosses this field. */
  error: { code: VaultErrorCode; message: string };
}

export type OperationResponse =
  | OperationResultMessage
  | OperationProgressMessage
  | OperationErrorMessage;

const operationNames: ReadonlySet<string> = new Set<OperationName>([
  "create",
  "analyze",
  "open",
  "downloadSelected",
  "preview",
  "exportZip",
  "hideText",
  "revealText",
]);

export function isOperationRequest(value: unknown): value is OperationRequest {
  if (!value || typeof value !== "object") return false;
  const request = value as Record<string, unknown>;
  return (
    request.version === OPERATION_PROTOCOL_VERSION &&
    request.type === "request" &&
    typeof request.operationId === "string" &&
    request.operationId.length > 0 &&
    typeof request.operation === "string" &&
    operationNames.has(request.operation) &&
    Boolean(request.payload) &&
    typeof request.payload === "object"
  );
}
