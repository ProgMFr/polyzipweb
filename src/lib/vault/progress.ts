export const VAULT_PROGRESS_STAGES = [
  "reading", "analyzing", "compressing", "deriving-key", "encrypting",
  "signing", "authenticating", "decrypting", "opening-archive", "assembling",
  "encoding-text", "decoding-text", "decompressing", "previewing", "exporting", "completed",
] as const;

export type VaultProgressStage = typeof VAULT_PROGRESS_STAGES[number];
export interface VaultProgress {
  stage: VaultProgressStage;
  processedBytes: number;
  totalBytes: number;
  phase?: "started" | "completed";
}
export type VaultProgressCallback = (progress: VaultProgress) => void;

/** Report at the actual operation boundary, including stages with no byte meter. */
export function reportProgress(
  callback: VaultProgressCallback | undefined,
  stage: VaultProgressStage,
  phase: "started" | "completed",
  totalBytes = 0,
) {
  callback?.({ stage, phase, processedBytes: phase === "completed" ? totalBytes : 0, totalBytes });
}
