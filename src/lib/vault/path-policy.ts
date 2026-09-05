import { UTF8 } from "./bytes";
import { VaultError } from "./errors";

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
const FORBIDDEN_CHARACTERS = /[\u0000-\u001f\u007f<>:"|?*]/;

export function sanitizeArchivePath(input: string, options?: { directory?: boolean }) {
  if (!input) throw new VaultError("unsafe-archive", "Archive paths cannot be empty.");
  const slashPath = input.replaceAll("\\", "/");
  const directory = options?.directory ?? slashPath.endsWith("/");
  const withoutTrailingSlash = directory ? slashPath.replace(/\/+$/, "") : slashPath;

  if (
    withoutTrailingSlash.startsWith("/") ||
    withoutTrailingSlash.startsWith("//") ||
    /^[A-Za-z]:/.test(withoutTrailingSlash)
  ) {
    throw new VaultError("unsafe-archive", `Unsafe absolute archive path: ${input}`);
  }

  const rawSegments = withoutTrailingSlash.split("/");
  if (
    rawSegments.length === 0 ||
    rawSegments.some((segment) => segment === "" || segment === "." || segment === "..")
  ) {
    throw new VaultError("unsafe-archive", `Unsafe archive path: ${input}`);
  }

  const normalizedSegments = rawSegments.map((segment) => segment.normalize("NFC"));
  for (const segment of normalizedSegments) {
    if (
      FORBIDDEN_CHARACTERS.test(segment) ||
      WINDOWS_RESERVED.test(segment) ||
      segment.endsWith(".") ||
      segment.endsWith(" ") ||
      UTF8.encode(segment).byteLength > 255
    ) {
      throw new VaultError("unsafe-archive", `Unsafe archive path segment: ${segment}`);
    }
  }

  const normalized = normalizedSegments.join("/");
  if (UTF8.encode(normalized).byteLength > 1024) {
    throw new VaultError("unsafe-archive", "The archive path is too long.");
  }
  return directory ? `${normalized}/` : normalized;
}

export function archivePathKey(path: string) {
  return path.normalize("NFC").toLowerCase();
}
