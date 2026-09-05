import { createHash, randomFillSync } from "node:crypto";
import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DiskVaultEngine } from "./disk-vault";
import { nodeDiskSpace } from "./testing/node-disk";
import { blobChunks } from "./disk-storage";
import { MAX_HIDDEN_FILE_BYTES, STREAM_CHUNK_BYTES } from "./limits";

// Opt-in: creates ~2 GiB of actual temporary files and removes them afterwards.
// Uses the production engine with a filesystem adapter; this is NOT a claim of
// native-browser OPFS/structured-clone/download verification.
describe.skipIf(process.env.POLYZIP_LARGE_TEST !== "1")("500 MiB disk-backed acceptance", () => {
  it.each([1, 125])("encrypts, authenticates, opens, extracts and hashes exactly 500 MiB across %i files", async (fileCount) => {
    const sourceSpace = nodeDiskSpace();
    const createSpace = nodeDiskSpace();
    const openSpace = nodeDiskSpace();
    let peakRss = process.memoryUsage().rss;
    let peakArrayBuffers = process.memoryUsage().arrayBuffers;
    const sample = () => {
      const usage = process.memoryUsage();
      peakRss = Math.max(peakRss, usage.rss);
      peakArrayBuffers = Math.max(peakArrayBuffers, usage.arrayBuffers);
    };
    const startRss = peakRss;
    const phases: Record<string, number> = {};
    let report: Record<string, unknown> | undefined;
    let messages = 0;
    const progress = () => { messages++; sample(); };
    try {
      const source = await sourceSpace.create(MAX_HIDDEN_FILE_BYTES);
      const block = new Uint8Array(STREAM_CHUNK_BYTES);
      const expected = createHash("sha256");
      for (let i = 0; i < 500; i++) {
        randomFillSync(block);
        source.write(block);
        expected.update(block);
      }
      block.fill(0);
      const sourceBlob = await source.blob();
      // Preserve disk backing: new File([blob]) can copy the complete file in
      // Node. Browser File objects already have these metadata properties.
      Object.defineProperty(sourceBlob, "name", { value: "500MiB.bin" });
      const noWholeRead = () => { throw new Error("Whole-file arrayBuffer() is forbidden"); };
      Object.defineProperty(sourceBlob, "arrayBuffer", { value: noWholeRead });
      const sources = Array.from({ length: fileCount }, (_, index) => {
        const part = sourceBlob.slice(index * MAX_HIDDEN_FILE_BYTES / fileCount, (index + 1) * MAX_HIDDEN_FILE_BYTES / fileCount);
        const path = `part-${index}.bin`;
        Object.defineProperty(part, "name", { value: path });
        Object.defineProperty(part, "arrayBuffer", { value: noWholeRead });
        return { file: part as File, path };
      });
      const creator = new DiskVaultEngine(createSpace);
      let started = performance.now();
      const created = await creator.create({
        cover: new File([new Uint8Array([255, 216, 255, 224])], "cover.jpg"),
        sources,
        password: "acceptance-test-only-password",
        onProgress: progress,
      });
      phases.encryptMs = Math.round(performance.now() - started);
      sample();
      expect(createSpace.count).toBe(1);
      expect(created.blob.size).toBeGreaterThan(MAX_HIDDEN_FILE_BYTES);
      expect(created.blob.size).toBeLessThan(MAX_HIDDEN_FILE_BYTES + 32 * 1024 * 1024);
      Object.defineProperty(created.blob, "name", { value: created.fileName });
      Object.defineProperty(created.blob, "arrayBuffer", { value: noWholeRead });
      const reader = new DiskVaultEngine(openSpace);
      started = performance.now();
      const opened = await reader.open({ file: created.blob as File, password: "acceptance-test-only-password", onProgress: progress });
      phases.openMs = Math.round(performance.now() - started);
      expect(opened.entries).toHaveLength(fileCount);
      expect(opened.entries.reduce((sum, entry) => sum + entry.size, 0)).toBe(MAX_HIDDEN_FILE_BYTES);
      expect(openSpace.count).toBe(1); // No eager inflation copies.
      started = performance.now();
      const actual = createHash("sha256");
      for (const entry of opened.entries) {
        const extracted = await reader.downloadSelected({ sessionId: "test", names: [entry.name] }, progress);
        for await (const bytes of blobChunks(extracted.blob)) { actual.update(bytes); sample(); }
        expect(extracted.blob.size).toBe(entry.size);
      }
      phases.extractMs = Math.round(performance.now() - started);
      expect(actual.digest("hex")).toBe(expected.digest("hex"));
      expect(createSpace.maxRead).toBeLessThanOrEqual(STREAM_CHUNK_BYTES);
      expect(createSpace.maxWrite).toBeLessThanOrEqual(STREAM_CHUNK_BYTES + 16);
      expect(openSpace.maxWrite).toBeLessThanOrEqual(STREAM_CHUNK_BYTES);
      // Sampling is not an exact browser memory ceiling; allocation/IO guards
      // above are deterministic. Print honest host measurements for the report.
      report = {
        environment: "Node filesystem adapter; not native browser OPFS",
        fileCount, inputBytes: MAX_HIDDEN_FILE_BYTES, outputBytes: created.blob.size, ...phases,
        peakRssMiB: +(peakRss / 1048576).toFixed(1),
        rssGrowthMiB: +((peakRss - startRss) / 1048576).toFixed(1),
        peakArrayBuffersMiB: +(peakArrayBuffers / 1048576).toFixed(1),
        largestReadBytes: createSpace.maxRead, largestWriteBytes: createSpace.maxWrite,
        progressMessages: messages, sha256Match: true,
      };
    } finally {
      await sourceSpace.dispose(); await createSpace.dispose(); await openSpace.dispose();
    }
    writeFileSync(new URL(`../../../docs/verification/500-mib-${fileCount}-files.json`, import.meta.url), JSON.stringify({ ...report, temporaryFilesCleaned: true }, null, 2) + "\n");
  }, 300_000);
});
