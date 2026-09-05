import { equalBytes } from "./bytes";
import { VaultError } from "./errors";
import { MAX_ARCHIVE_ENTRIES, MAX_IN_MEMORY_BYTES, assertByteLimit } from "./limits";

// Supported profile: single-disk ZIP32, stored/DEFLATE, UTF-8 or CP437 names,
// optional ZIP32 data descriptors. Header layouts follow PKWARE APPNOTE 6.3.10:
// https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT (sections 4.3–4.4).
export interface ZipMetadataEntry {
  name: string;
  originalSize: number;
  compressedSize: number;
  compression: 0 | 8;
  crc32: number;
  dataOffset: number;
}

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_DIRECTORY = 0x06054b50;
const DATA_DESCRIPTOR = 0x08074b50;
const ZIP64_LOCATOR = 0x07064b50;
const DESCRIPTOR_FLAG = 0x0008;
const UTF8_FLAG = 0x0800;
const ALLOWED_FLAGS = DESCRIPTOR_FLAG | UTF8_FLAG | 0x0006;

// High half of the published CP437 mapping; ASCII/control bytes map directly.
// https://www.unicode.org/Public/MAPPINGS/VENDORS/MICSFT/PC/CP437.TXT
const CP437_HIGH =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»" +
  "░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀" +
  "αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0";

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) {
    crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return crc >>> 0;
});

export function zipCrc32(bytes: Uint8Array) {
  return updateZipCrc32(0, bytes);
}

export function updateZipCrc32(previous: number, bytes: Uint8Array) {
  let crc = previous ^ 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function corrupt(message: string): never {
  throw new VaultError("corrupt-archive", message);
}

function unsupported(message: string): never {
  throw new VaultError("unsupported-version", message);
}

function decodeName(bytes: Uint8Array, flags: number) {
  if (flags & UTF8_FLAG) {
    try {
      // Keep any BOM as part of the filename instead of silently changing it.
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      corrupt("The ZIP filename is not valid UTF-8.");
    }
  }
  let name = "";
  for (const byte of bytes) name += byte < 128 ? String.fromCharCode(byte) : CP437_HIGH[byte - 128];
  return name;
}

export interface ZipRandomReader {
  size: number;
  read(offset: number, length: number): Uint8Array;
}

export function readZipMetadata(
  input: Uint8Array | ZipRandomReader,
  limits = { archiveBytes: MAX_IN_MEMORY_BYTES, expandedBytes: MAX_IN_MEMORY_BYTES },
): ZipMetadataEntry[] {
  const size = input instanceof Uint8Array ? input.byteLength : input.size;
  assertByteLimit(size, limits.archiveBytes, "ZIP archive");
  // A sliding 64 KiB header cache keeps this exact same strict parser usable
  // with OPFS random reads. No payload-sized allocation or duplicate parser.
  let cache = new Uint8Array(0) as Uint8Array;
  let cacheOffset = 0;
  const slice = (start: number, end: number) => {
    if (input instanceof Uint8Array) return input.subarray(start, end);
    if (start < cacheOffset || end > cacheOffset + cache.length) {
      cacheOffset = start;
      cache = input.read(start, Math.min(size - start, Math.max(65536, end - start)));
    }
    return cache.subarray(start - cacheOffset, end - cacheOffset);
  };
  const bytes = { length: size, byteLength: size, subarray: slice };
  const requireRange = (offset: number, length: number, end = bytes.byteLength) => {
    if (offset < 0 || length < 0 || offset > end || length > end - offset) {
      corrupt("A ZIP header or entry extends outside its declared bounds.");
    }
  };
  const u16 = (offset: number) => { const b = slice(offset, offset + 2); return b[0] | (b[1] << 8); };
  const u32 = (offset: number) => { const b = slice(offset, offset + 4); return (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0; };

  const validateExtra = (offset: number, length: number) => {
    const end = offset + length;
    for (let position = offset; position < end;) {
      requireRange(position, 4, end);
      const id = u16(position);
      const size = u16(position + 2);
      requireRange(position + 4, size, end);
      if (id === 0x0001) unsupported("ZIP64 archives are not supported by the browser engine.");
      if (id === 0x9901 || id === 0x0017) unsupported("Encrypted ZIP entries are not supported.");
      if (id === 0x7075) {
        unsupported("Unicode-path ZIP extra fields are not supported; use UTF-8 filename flags.");
      }
      position += 4 + size;
    }
  };

  // The EOCD's comment must terminate at the actual end of the input. Do not
  // accept a record found before trailing bytes or an unbounded signature scan.
  let eocd = -1;
  // Prime the backwards EOCD scan once instead of seeking for every byte.
  slice(Math.max(0, size - 65557), size);
  for (let position = bytes.length - 22; position >= Math.max(0, bytes.length - 65557); position -= 1) {
    if (u32(position) === END_OF_DIRECTORY && position + 22 + u16(position + 20) === bytes.length) {
      eocd = position;
      break;
    }
  }
  if (eocd < 0) corrupt("The ZIP end-of-directory record is missing or truncated.");
  if (eocd >= 20 && u32(eocd - 20) === ZIP64_LOCATOR) {
    unsupported("ZIP64 archives are not supported by the browser engine.");
  }
  const entryCount = u16(eocd + 10);
  const directorySize = u32(eocd + 12);
  const directoryOffset = u32(eocd + 16);
  if (entryCount === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) {
    unsupported("ZIP64 archives are not supported by the browser engine.");
  }
  assertByteLimit(directorySize, 32 * 1024 * 1024, "ZIP directory metadata");
  if (u16(eocd + 4) !== 0 || u16(eocd + 6) !== 0 || u16(eocd + 8) !== entryCount) {
    unsupported("Multi-disk ZIP archives are not supported.");
  }
  if (entryCount > MAX_ARCHIVE_ENTRIES) {
    throw new VaultError("size-limit-exceeded", "The archive contains too many entries.");
  }
  requireRange(directoryOffset, directorySize, eocd);
  if (directoryOffset + directorySize !== eocd) {
    unsupported("Extra ZIP directory records or ZIP64 extensions are not supported.");
  }

  interface PendingEntry extends ZipMetadataEntry {
    localOffset: number;
    flags: number;
    version: number;
    rawName: Uint8Array;
  }
  const entries: PendingEntry[] = [];
  let position = directoryOffset;
  let expandedBytes = 0;
  for (let index = 0; index < entryCount; index += 1) {
    requireRange(position, 46, eocd);
    if (u32(position) !== CENTRAL_HEADER) corrupt("Invalid ZIP central-directory signature.");
    const version = u16(position + 6);
    const flags = u16(position + 8);
    const compression = u16(position + 10);
    const compressedSize = u32(position + 20);
    const originalSize = u32(position + 24);
    const nameLength = u16(position + 28);
    const extraLength = u16(position + 30);
    const commentLength = u16(position + 32);
    const localOffset = u32(position + 42);
    requireRange(position + 46, nameLength + extraLength + commentLength, eocd);
    if (version > 20) unsupported("This ZIP entry requires an unsupported ZIP format version.");
    if (version < 10) corrupt("The ZIP entry has an invalid extraction version.");
    if (flags & 0x0001) unsupported("Encrypted ZIP entries are not supported.");
    if (flags & ~ALLOWED_FLAGS) unsupported("The ZIP entry uses unsupported general-purpose flags.");
    if (compression !== 0 && compression !== 8) unsupported("Only stored and DEFLATE ZIP entries are supported.");
    if (compression === 0 && (flags & 0x0006)) corrupt("Stored ZIP entries have invalid compression flags.");
    if (u16(position + 34) !== 0) unsupported("Multi-disk ZIP entries are not supported.");
    if (compressedSize === 0xffffffff || originalSize === 0xffffffff || localOffset === 0xffffffff) {
      unsupported("ZIP64 entries are not supported by the browser engine.");
    }
    expandedBytes += originalSize;
    assertByteLimit(expandedBytes, limits.expandedBytes, "Expanded ZIP archive");
    if (nameLength > 1024) unsupported("The ZIP filename is too long.");
    // Own only the name, not each distinct 64 KiB disk cache window.
    const rawName = bytes.subarray(position + 46, position + 46 + nameLength).slice();
    const name = decodeName(rawName, flags);
    validateExtra(position + 46 + nameLength, extraLength);
    const attributes = u32(position + 38);
    const host = u16(position + 4) >>> 8;
    const fileType = (host === 3 || host === 19) ? ((attributes >>> 16) & 0xf000) : 0;
    if (fileType !== 0 && fileType !== 0x8000 && fileType !== 0x4000) {
      unsupported("Symbolic links and special ZIP entries are not supported.");
    }
    if (attributes & 0x0008) unsupported("ZIP volume-label entries are not supported.");
    if (((attributes & 0x0010) || fileType === 0x4000) && !name.endsWith("/")) {
      corrupt("A ZIP directory attribute conflicts with its filename.");
    }
    if (name.endsWith("/") && (originalSize !== 0 || fileType === 0x8000)) {
      corrupt("The ZIP directory contains file data or conflicting file attributes.");
    }
    if (compression === 0 && originalSize !== compressedSize) {
      corrupt("A stored ZIP entry has inconsistent compressed and original sizes.");
    }
    entries.push({
      name, originalSize, compressedSize, compression, crc32: u32(position + 16),
      localOffset, flags, version, rawName, dataOffset: 0,
    });
    position += 46 + nameLength + extraLength + commentLength;
  }
  if (position !== eocd) corrupt("ZIP directory size or entry count is inconsistent.");

  const ranges: { start: number; end: number }[] = [];
  for (const entry of entries) {
    const offset = entry.localOffset;
    requireRange(offset, 30, directoryOffset);
    if (u32(offset) !== LOCAL_HEADER) corrupt("Invalid ZIP local-header signature.");
    if (u16(offset + 4) !== entry.version || u16(offset + 6) !== entry.flags || u16(offset + 8) !== entry.compression) {
      corrupt("ZIP local and central headers disagree on the entry format.");
    }
    const nameLength = u16(offset + 26);
    const extraLength = u16(offset + 28);
    requireRange(offset + 30, nameLength + extraLength, directoryOffset);
    if (!equalBytes(entry.rawName, bytes.subarray(offset + 30, offset + 30 + nameLength))) {
      corrupt("ZIP local and central filenames do not match.");
    }
    validateExtra(offset + 30 + nameLength, extraLength);
    const localValues = [u32(offset + 14), u32(offset + 18), u32(offset + 22)];
    const expectedValues = [entry.crc32, entry.compressedSize, entry.originalSize];
    const descriptor = Boolean(entry.flags & DESCRIPTOR_FLAG);
    if (localValues.some((value, index) => value !== expectedValues[index] && !(descriptor && value === 0))) {
      corrupt("ZIP local and central checksums or sizes do not match.");
    }
    entry.dataOffset = offset + 30 + nameLength + extraLength;
    requireRange(entry.dataOffset, entry.compressedSize, directoryOffset);
    let end = entry.dataOffset + entry.compressedSize;
    if (descriptor) {
      const matchesDescriptor = (start: number) => start + 12 <= directoryOffset &&
        expectedValues.every((value, index) => u32(start + index * 4) === value);
      const unsigned = matchesDescriptor(end);
      const signed = end + 16 <= directoryOffset && u32(end) === DATA_DESCRIPTOR && matchesDescriptor(end + 4);
      if (unsigned === signed) corrupt("The ZIP data descriptor is missing, ambiguous, or inconsistent.");
      end += signed ? 16 : 12;
    }
    ranges.push({ start: offset, end });
  }
  // Reject overlapping aliases, hidden payload gaps and prepended/recovery
  // records rather than making assumptions about which entry bytes are real.
  ranges.sort((left, right) => left.start - right.start);
  let previousEnd = 0;
  for (const range of ranges) {
    if (range.start !== previousEnd) corrupt("ZIP entries overlap or leave unreferenced payload bytes.");
    previousEnd = range.end;
  }
  if (previousEnd !== directoryOffset) corrupt("ZIP local-entry bounds do not match the directory offset.");
  return entries;
}
