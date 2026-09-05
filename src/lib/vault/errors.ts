export type VaultErrorCode =
  | "cancelled"
  | "clean-file"
  | "corrupt-archive"
  | "invalid-format"
  | "invalid-password"
  | "unsupported-version"
  | "unsafe-archive"
  | "size-limit-exceeded"
  | "file-not-found"
  | "operation-failed";

export class VaultError extends Error {
  readonly code: VaultErrorCode;
  readonly cause?: unknown;

  constructor(code: VaultErrorCode, message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = "VaultError";
    this.code = code;
    this.cause = options?.cause;
  }
}

export function asVaultError(error: unknown, fallbackMessage = "The vault operation failed.") {
  if (error instanceof VaultError) return error;
  return new VaultError("operation-failed", fallbackMessage, { cause: error });
}
