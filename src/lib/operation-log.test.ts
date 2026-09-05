import { describe, expect, it } from "vitest";
import { appendOperationProgress, interruptOperationLog, MAX_OPERATION_LOG_ENTRIES, type OperationLogEntry } from "./operation-log";

describe("actual operation transcript", () => {
  it("coalesces byte updates without inventing future stages or completion", () => {
    let entries = appendOperationProgress([], { stage: "reading", processedBytes: 0, totalBytes: 10 }, 12);
    entries = appendOperationProgress(entries, { stage: "reading", processedBytes: 4, totalBytes: 10 }, 24);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ startedMs: 12, updatedMs: 24, processedBytes: 4, status: "running" });
    entries = appendOperationProgress(entries, { stage: "reading", processedBytes: 10, totalBytes: 10 }, 40);
    expect(entries[0]).toMatchObject({ startedMs: 12, status: "done" });
    entries = appendOperationProgress(entries, { stage: "compressing", phase: "started", processedBytes: 0, totalBytes: 10 }, 41);
    expect(entries.map((entry) => entry.stage)).toEqual(["reading", "compressing"]);
    expect(entries[1].status).toBe("running");
  });

  it("requires an explicit completion event for stages without byte progress", () => {
    let entries = appendOperationProgress([], { stage: "deriving-key", phase: "started", processedBytes: 0, totalBytes: 0 }, 10);
    expect(entries[0].status).toBe("running");
    entries = appendOperationProgress(entries, { stage: "deriving-key", phase: "completed", processedBytes: 0, totalBytes: 0 }, 200);
    expect(entries).toHaveLength(1);
    expect(entries[0].status).toBe("done");
  });

  it("does not declare a previous unfinished stage successful just because a new one starts", () => {
    let entries = appendOperationProgress([], { stage: "reading", processedBytes: 0, totalBytes: 10 }, 0);
    entries = appendOperationProgress(entries, { stage: "compressing", processedBytes: 0, totalBytes: 10 }, 10);
    expect(entries.map((entry) => entry.status)).toEqual(["running", "running"]);
  });

  it("caps the transcript and distinguishes a repeated stage in a later request", () => {
    let entries: OperationLogEntry[] = [];
    for (let index = 0; index < 100; index++) {
      entries = appendOperationProgress(entries, { stage: "reading", phase: "started", processedBytes: 0, totalBytes: 1 }, index);
      entries = appendOperationProgress(entries, { stage: "reading", phase: "completed", processedBytes: 1, totalBytes: 1 }, index + .5);
    }
    expect(entries).toHaveLength(MAX_OPERATION_LOG_ENTRIES);
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(MAX_OPERATION_LOG_ENTRIES);
  });

  it.each(["failed", "cancelled"] as const)("marks only unfinished work %s", (status) => {
    let entries = appendOperationProgress([], { stage: "reading", phase: "completed", processedBytes: 1, totalBytes: 1 }, 5);
    entries = appendOperationProgress(entries, { stage: "deriving-key", phase: "started", processedBytes: 0, totalBytes: 0 }, 6);
    expect(interruptOperationLog(entries, status).map((entry) => entry.status)).toEqual(["done", status]);
    expect(entries[1].status).toBe("running");
  });
});
