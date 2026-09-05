import { Zip, ZipDeflate, ZipPassThrough, inflateSync, zipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";

import { concatBytes, UTF8 } from "./bytes";
import { readZipArchive } from "./zip";
import { readZipMetadata, zipCrc32 } from "./zip-metadata";

vi.mock("fflate", { spy: true });
afterEach(() => vi.clearAllMocks());

const CONTENT = UTF8.encode("private content that must not be truncated");

function fixture(level: 0 | 6 = 6) {
  return zipSync({ "file.txt": [CONTENT, { level }] });
}

function locations(archive: Uint8Array) {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const eocd = archive.length - 22;
  const central = view.getUint32(eocd + 16, true);
  const local = view.getUint32(central + 42, true);
  const data = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
  return { view, eocd, central, local, data };
}

function setOriginalSize(archive: Uint8Array, size: number, crc = zipCrc32(CONTENT)) {
  const { view, central, local } = locations(archive);
  view.setUint32(local + 22, size, true);
  view.setUint32(central + 24, size, true);
  view.setUint32(local + 14, crc, true);
  view.setUint32(central + 16, crc, true);
}

function descriptorFixture(deflated: boolean, signed: boolean) {
  const chunks: Uint8Array[] = [];
  const archive = new Zip((error, bytes) => {
    if (error) throw error;
    chunks.push(bytes);
  });
  const entry = deflated ? new ZipDeflate("file.txt") : new ZipPassThrough("file.txt");
  archive.add(entry);
  entry.push(CONTENT, true);
  archive.end();
  const original = concatBytes(...chunks);
  if (signed) return original;
  const { view, central, data } = locations(original);
  const descriptor = data + view.getUint32(central + 20, true);
  const unsigned = concatBytes(original.subarray(0, descriptor), original.subarray(descriptor + 4));
  const adjusted = new DataView(unsigned.buffer);
  adjusted.setUint32(unsigned.length - 22 + 16, central - 4, true);
  return unsigned;
}

function expectCorrupt(archive: Uint8Array) {
  expect(() => readZipArchive(archive)).toThrowError(expect.objectContaining({ code: "corrupt-archive" }));
}

describe("strict ZIP integrity", () => {
  it("matches the standard CRC32 check vector", () => {
    expect(zipCrc32(UTF8.encode("123456789"))).toBe(0xcbf43926);
    expect(zipCrc32(new Uint8Array())).toBe(0);
  });

  it.each([0, 4])("rejects an understated size of %i even with the truncated-content CRC", (claimedSize) => {
    const archive = fixture();
    setOriginalSize(archive, claimedSize, zipCrc32(CONTENT.subarray(0, claimedSize)));
    expectCorrupt(archive);
    const output = vi.mocked(inflateSync).mock.calls[0][1]?.out;
    expect(output?.byteLength).toBe(claimedSize + 1);
    expect(output?.every((byte) => byte === 0)).toBe(true);
  });

  it("rejects an overstated original size", () => {
    const archive = fixture();
    setOriginalSize(archive, CONTENT.byteLength + 4);
    expectCorrupt(archive);
  });

  it("rejects altered stored file bytes by CRC32", () => {
    const archive = fixture(0);
    const { data } = locations(archive);
    archive[data] ^= 0x01;
    expect(() => readZipArchive(archive)).toThrowError(/checksum mismatch/);
  });

  it("checks deflated output CRC32 independently of agreeing header CRCs", () => {
    const archive = fixture();
    setOriginalSize(archive, CONTENT.byteLength, zipCrc32(CONTENT) ^ 0xffffffff);
    expect(() => readZipArchive(archive)).toThrowError(/checksum mismatch/);
  });

  it("rejects an understated stored DEFLATE block without growing the fixed output buffer", () => {
    const chunks: Uint8Array[] = [];
    const zip = new Zip((error, data) => {
      if (error) throw error;
      chunks.push(data);
    });
    // ZipDeflate still uses method 8 with level 0, forcing a stored DEFLATE
    // block whose TypedArray.set fails when the caller's output is too small.
    const entry = new ZipDeflate("file.txt", { level: 0 });
    zip.add(entry);
    entry.push(CONTENT, true);
    zip.end();
    const archive = concatBytes(...chunks);
    const { view, central, data } = locations(archive);
    const descriptor = data + view.getUint32(central + 20, true);
    view.setUint32(central + 24, 4, true);
    view.setUint32(descriptor + 12, 4, true);
    expectCorrupt(archive);
    expect(vi.mocked(inflateSync).mock.calls[0][1]?.out?.byteLength).toBe(5);
  });

  it("rejects changed descriptor sizes before inflating", () => {
    const archive = descriptorFixture(true, true);
    const { view, central, data } = locations(archive);
    const descriptor = data + view.getUint32(central + 20, true);
    view.setUint32(descriptor + 12, CONTENT.byteLength + 1, true);
    expectCorrupt(archive);
    expect(inflateSync).not.toHaveBeenCalled();
  });

  it("rejects local/central size disagreement before inflating", () => {
    const archive = fixture();
    const { view, central } = locations(archive);
    view.setUint32(central + 24, 4, true);
    expectCorrupt(archive);
    expect(inflateSync).not.toHaveBeenCalled();
  });
});

describe("supported standard ZIP profile", () => {
  it.each([0, 6] as const)("round-trips compression level %i", (level) => {
    expect(readZipArchive(fixture(level))[0].data).toEqual(CONTENT);
  });

  it.each([
    [false, false], [false, true], [true, false], [true, true],
  ])("supports data descriptors (deflated=%s, signature=%s)", (deflated, signed) => {
    expect(readZipArchive(descriptorFixture(deflated, signed))[0].data).toEqual(CONTENT);
  });

  it("supports an empty ZIP and zero-content directory entries", () => {
    expect(readZipArchive(zipSync({}))).toEqual([]);
    const entries = readZipArchive(zipSync({ "empty/": new Uint8Array() }));
    expect(entries).toEqual([{ name: "empty/", size: 0, compressedSize: 2, isDirectory: true, data: undefined }]);
  });

  it("supports flagged UTF-8 names", () => {
    const archive = zipSync({ "مجلد/رسالة.txt": CONTENT });
    expect(readZipArchive(archive)[0].name).toBe("مجلد/رسالة.txt");
  });

  it("decodes unflagged CP437 names without guessing UTF-8 or Latin-1", () => {
    const archive = fixture();
    const { local, central } = locations(archive);
    archive[local + 30] = 0x82;
    archive[central + 46] = 0x82;
    expect(readZipArchive(archive)[0].name).toBe("éile.txt");
  });

  it("honors byteOffset and a legitimate archive comment", () => {
    const archive = fixture();
    const comment = UTF8.encode("Comment with PK\u0005\u0006 bytes, not an EOCD record.");
    new DataView(archive.buffer).setUint16(archive.length - 2, comment.length, true);
    const padded = concatBytes(Uint8Array.of(7, 7), archive, comment, Uint8Array.of(9));
    const bytes = padded.subarray(2, padded.length - 1);
    expect(readZipArchive(bytes)[0].data).toEqual(CONTENT);
  });
});

describe("ZIP metadata validation", () => {
  it.each([
    ["local signature", (archive: Uint8Array) => { locations(archive).view.setUint32(0, 0, true); }],
    ["central signature", (archive: Uint8Array) => { const { view, central } = locations(archive); view.setUint32(central, 0, true); }],
    ["local filename", (archive: Uint8Array) => { archive[30] ^= 1; }],
    ["local flag mismatch", (archive: Uint8Array) => { locations(archive).view.setUint16(6, 0x0800, true); }],
    ["local filename bounds", (archive: Uint8Array) => { locations(archive).view.setUint16(26, 0xffff, true); }],
    ["central filename bounds", (archive: Uint8Array) => { const { view, central } = locations(archive); view.setUint16(central + 28, 0xffff, true); }],
    ["local offset bounds", (archive: Uint8Array) => { const { view, central } = locations(archive); view.setUint32(central + 42, central, true); }],
    ["compressed payload bounds", (archive: Uint8Array) => {
      const { view, central } = locations(archive);
      view.setUint32(18, archive.length, true);
      view.setUint32(central + 20, archive.length, true);
    }],
    ["stored size disagreement", (archive: Uint8Array) => {
      const { view, central } = locations(archive);
      view.setUint16(8, 0, true);
      view.setUint16(central + 10, 0, true);
    }],
  ] as const)("rejects %s before allocating deflated output", (_label, mutate) => {
    const archive = fixture();
    mutate(archive);
    expectCorrupt(archive);
    expect(inflateSync).not.toHaveBeenCalled();
  });

  it("rejects overlapping local records even if names, sizes and checksums agree", () => {
    const archive = zipSync({ "one.txt": CONTENT, "two.txt": CONTENT });
    const { view, central } = locations(archive);
    const nextCentral = central + 46 + view.getUint16(central + 28, true);
    archive.set(UTF8.encode("one.txt"), nextCentral + 46);
    view.setUint32(nextCentral + 42, 0, true);
    expect(() => readZipArchive(archive)).toThrowError(/overlap/);
    expect(inflateSync).not.toHaveBeenCalled();
  });

  it("rejects truncated extra-field headers", () => {
    const archive = zipSync({ "file.txt": [CONTENT, { extra: { 0x5455: Uint8Array.of(0) } }] });
    const { view, central } = locations(archive);
    const extra = central + 46 + view.getUint16(central + 28, true);
    view.setUint16(extra + 2, 40, true);
    expectCorrupt(archive);
  });

  it("rejects invalid UTF-8 rather than replacing undecodable bytes", () => {
    const archive = fixture();
    const { view, central } = locations(archive);
    archive[30] = 0xff;
    archive[central + 46] = 0xff;
    view.setUint16(6, 0x0800, true);
    view.setUint16(central + 8, 0x0800, true);
    expect(() => readZipArchive(archive)).toThrowError(/not valid UTF-8/);
  });

  it("rejects trailing data and truncated metadata", () => {
    expectCorrupt(concatBytes(fixture(), Uint8Array.of(0)));
    expectCorrupt(Uint8Array.of(0x50, 0x4b));
  });
});

describe("unsupported ZIP features", () => {
  it.each([
    ["encryption", (view: DataView, central: number) => view.setUint16(central + 8, 1, true)],
    ["unsupported flags", (view: DataView, central: number) => view.setUint16(central + 8, 0x10, true)],
    ["compression method", (view: DataView, central: number) => view.setUint16(central + 10, 12, true)],
    ["ZIP64 size", (view: DataView, central: number) => view.setUint32(central + 24, 0xffffffff, true)],
    ["ZIP64 version", (view: DataView, central: number) => view.setUint16(central + 6, 45, true)],
    ["symbolic link", (view: DataView, central: number) => {
      view.setUint16(central + 4, 0x0314, true);
      view.setUint32(central + 38, 0xa1ff0000, true);
    }],
  ] as const)("rejects %s explicitly", (_label, mutate) => {
    const archive = fixture();
    const { view, central } = locations(archive);
    mutate(view, central);
    expect(() => readZipArchive(archive)).toThrowError(expect.objectContaining({ code: "unsupported-version" }));
    expect(inflateSync).not.toHaveBeenCalled();
  });

  it.each([0x0001, 0x7075, 0x9901])("rejects interpretation-changing extra field %i explicitly", (id) => {
    const archive = zipSync({ "file.txt": [CONTENT, { extra: { [id]: Uint8Array.of(0) } }] });
    expect(() => readZipArchive(archive)).toThrowError(expect.objectContaining({ code: "unsupported-version" }));
  });

  it("rejects multi-disk records", () => {
    const archive = fixture();
    const { view, eocd } = locations(archive);
    view.setUint16(eocd + 4, 1, true);
    expect(() => readZipMetadata(archive)).toThrowError(expect.objectContaining({ code: "unsupported-version" }));
  });
});
