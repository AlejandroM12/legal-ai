// Copia el worker y los recursos de pdf.js a public/pdfjs para que el visor los
// sirva desde el mismo origen (la CSP no permite cargar nada de terceros).
// Es un artefacto generado: public/pdfjs está en .gitignore.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const pdfjs = dirname(require.resolve("pdfjs-dist/package.json"));
const target = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "pdfjs");

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(join(pdfjs, "build", "pdf.worker.min.mjs"), join(target, "pdf.worker.min.mjs"));
for (const folder of ["standard_fonts", "cmaps", "wasm", "iccs"]) {
  if (existsSync(join(pdfjs, folder))) cpSync(join(pdfjs, folder), join(target, folder), { recursive: true });
}
console.log("pdf.js copiado a public/pdfjs");
