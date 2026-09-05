import { describe, expect, it } from "vitest";

import {
  MAX_IN_MEMORY_BYTES,
  createVault,
  extractSelected,
  openVault,
  openVaultEntry,
} from "./browser-vault";
import { sanitizeArchivePath } from "./path-policy";

function fixtureFiles() {
  const cover = new File([Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])], "cover.jpg", {
    type: "image/jpeg",
  });
  const source = new File([new TextEncoder().encode("private test content")], "private.txt", {
    type: "text/plain",
  });
  return { cover, sources: [{ file: source, path: "notes/private.txt" }] };
}

describe("browser PolyZip engine", () => {
  it.each([undefined, "correct-horse-battery"])(
    "creates and opens a byte-compatible V2 vault (password=%s)",
    async (password) => {
      const fixture = fixtureFiles();
      const created = await createVault({ ...fixture, password });
      expect(created.analysis.format).toBe("v2");
      expect(created.analysis.encrypted).toBe(Boolean(password));
      expect(created.blob.type).toBe("image/jpeg");

      const vault = new File([created.blob], created.fileName, { type: created.blob.type });
      const opened = await openVault({ file: vault, password });
      expect(opened.entries.map((entry) => entry.name)).toContain("notes/private.txt");
      expect(new TextDecoder().decode(openVaultEntry(opened.entries, "notes/private.txt"))).toBe(
        "private test content",
      );
      expect(extractSelected(opened.entries, ["notes/private.txt"])).toHaveLength(1);
    },
  );

  it("authenticates encrypted vaults before decrypting", async () => {
    const created = await createVault({ ...fixtureFiles(), password: "correct-password" });
    const vault = new File([created.blob], created.fileName);
    await expect(openVault({ file: vault, password: "wrong-password" })).rejects.toMatchObject({
      code: "invalid-password",
    });

    const tampered = new Uint8Array(await created.blob.arrayBuffer());
    tampered[created.analysis.payloadOffset + 3] ^= 0xff;
    await expect(
      openVault({ file: new File([tampered], created.fileName), password: "correct-password" }),
    ).rejects.toMatchObject({ code: "invalid-password" });
  });

  it("enforces safe portable paths", () => {
    expect(sanitizeArchivePath("notes/رسالة.txt")).toBe("notes/رسالة.txt");
    for (const path of ["../secret.txt", "folder/../secret.txt", "/root.txt", "C:\\secret.txt", "CON"]) {
      expect(() => sanitizeArchivePath(path)).toThrowError(
        expect.objectContaining({ code: "unsafe-archive" }),
      );
    }
  });

  it("rejects inputs above the explicit whole-buffer cap before reading them", async () => {
    const fixture = fixtureFiles();
    const oversized = {
      name: "huge.bin",
      size: MAX_IN_MEMORY_BYTES + 1,
      arrayBuffer: () => Promise.reject(new Error("must not be read")),
    } as unknown as File;
    await expect(
      createVault({ cover: fixture.cover, sources: [{ file: oversized, path: "huge.bin" }] }),
    ).rejects.toMatchObject({ code: "size-limit-exceeded" });
  });
});
