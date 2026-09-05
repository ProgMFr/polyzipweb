import type { Locale } from "./i18n";
import type { VaultProgress, VaultProgressStage } from "./vault/progress";

export interface OperationLogEntry extends VaultProgress {
  id: number;
  startedMs: number;
  updatedMs: number;
  status: "running" | "done" | "failed" | "cancelled";
}

export const MAX_OPERATION_LOG_ENTRIES = 32;

export function appendOperationProgress(
  entries: readonly OperationLogEntry[], progress: VaultProgress, elapsedMs: number,
): OperationLogEntry[] {
  const last = entries.at(-1);
  const status = progress.phase === "completed" || progress.stage === "completed" ||
    (!progress.phase && progress.totalBytes > 0 && progress.processedBytes === progress.totalBytes)
    ? "done" : "running";
  const update = last?.stage === progress.stage && !(last.status === "done" && status === "running");
  const entry: OperationLogEntry = {
    stage: progress.stage, phase: progress.phase,
    processedBytes: progress.processedBytes, totalBytes: progress.totalBytes,
    id: update ? last.id : (last?.id ?? 0) + 1,
    startedMs: update ? last.startedMs : elapsedMs, updatedMs: elapsedMs, status,
  };
  return [...(update ? entries.slice(0, -1) : entries), entry].slice(-MAX_OPERATION_LOG_ENTRIES);
}

export function interruptOperationLog(entries: readonly OperationLogEntry[], status: "failed" | "cancelled") {
  return entries.map((entry) => entry.status === "running" ? { ...entry, status } : entry);
}

const labels: Record<VaultProgressStage, [string, string]> = {
  reading: ["Reading files", "قراءة الملفات"],
  analyzing: ["Inspecting file format", "فحص تنسيق الملف"],
  compressing: ["Compressing data", "ضغط البيانات"],
  "deriving-key": ["Deriving encryption keys", "اشتقاق مفاتيح التشفير"],
  encrypting: ["Encrypting data", "تشفير البيانات"],
  signing: ["Computing integrity tag", "حساب رمز السلامة"],
  authenticating: ["Verifying integrity", "التحقق من السلامة"],
  decrypting: ["Decrypting data", "فك تشفير البيانات"],
  "opening-archive": ["Opening ZIP entries", "فتح ملفات ZIP"],
  assembling: ["Assembling vault file", "تجميع ملف الخزنة"],
  "encoding-text": ["Embedding encoded text", "تضمين النص المشفر"],
  "decoding-text": ["Decoding hidden text", "قراءة النص المخفي"],
  decompressing: ["Decompressing message", "فك ضغط الرسالة"],
  previewing: ["Reading preview data", "قراءة بيانات المعاينة"],
  exporting: ["Preparing download", "تجهيز التنزيل"],
  completed: ["Completed", "اكتمل"],
};

export function operationStageLabel(stage: VaultProgressStage, locale: Locale) {
  return labels[stage][locale === "ar" ? 1 : 0];
}
