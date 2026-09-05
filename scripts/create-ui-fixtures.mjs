/** Synthetic local inputs for repeatable Nightwire browser QA. Never shipped as UI data. */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";

const directory = new URL("../docs/verification/nightwire-inputs/", import.meta.url);
await mkdir(directory, { recursive: true });
const note = Buffer.alloc(24 * 1024, "PolyZip local terminal QA. Notes stay on this device.\n");
await writeFile(new URL("notes.txt", directory), note);
const pdf = Buffer.alloc(256 * 1024, "% Synthetic file-processing fixture.\n");
Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 0/Kids[]>>endobj\n").copy(pdf);
Buffer.from("\ntrailer<</Root 1 0 R>>\n%%EOF\n").copy(pdf, pdf.length - 29);
await writeFile(new URL("design.pdf", directory), pdf);
// Trailing cover bytes are deliberate: test the byte-preserving vault contract.
const jpeg = await readFile(new URL("../public/covers/image.jpg", import.meta.url));
const cover = Buffer.alloc(Math.round(1.2 * 1024 ** 2));
jpeg.copy(cover);
await writeFile(new URL("cover.jpg", directory), cover);
if (process.argv.includes("--animation")) {
  await writeFile(new URL("animation-input.bin", directory), randomBytes(48 * 1024 ** 2));
}
console.log("Created synthetic Nightwire browser inputs in docs/verification/nightwire-inputs.");
