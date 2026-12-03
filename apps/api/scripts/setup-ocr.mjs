// Descarga una sola vez los datos de idioma del OCR (español) a apps/api/ocr-data.
// Es la única descarga que hace la aplicación y solo ocurre cuando vos la pedís.
import { createWriteStream, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const here = dirname(fileURLToPath(import.meta.url));
const dir = process.env.OCR_LANG_PATH ?? join(here, "..", "ocr-data");
const file = join(dir, "spa.traineddata");
const url = "https://github.com/tesseract-ocr/tessdata_fast/raw/main/spa.traineddata";

if (existsSync(file) && statSync(file).size > 1_000_000) {
  console.log(`Ya está instalado: ${file}`);
  process.exit(0);
}

mkdirSync(dir, { recursive: true });
console.log(`Descargando ${url}`);
const response = await fetch(url);
if (!response.ok || !response.body) {
  console.error(`No se pudo descargar (HTTP ${response.status}). Descargalo a mano y guardalo como ${file}`);
  process.exit(1);
}
await pipeline(Readable.fromWeb(response.body), createWriteStream(file));
console.log(`Listo: ${file} (${Math.round(statSync(file).size / 1024)} KB)`);
