// Copies the fonts, character maps and decoders pdf.js loads at runtime into public/.
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const from = dirname(fileURLToPath(import.meta.resolve("pdfjs-dist/package.json")));
const to = fileURLToPath(new URL("../public/pdfjs/", import.meta.url));
mkdirSync(to, { recursive: true });
for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"])
  cpSync(join(from, dir), join(to, dir), { recursive: true });
