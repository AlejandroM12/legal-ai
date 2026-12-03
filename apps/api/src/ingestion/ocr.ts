import { createCanvas, DOMMatrix, ImageData, Path2D } from '@napi-rs/canvas';
import { existsSync } from 'fs';
import { join } from 'path';
import { createWorker, Worker } from 'tesseract.js';

interface RenderablePage {
  getViewport(params: { scale: number }): { width: number; height: number };
  render(params: {
    canvas: null;
    canvasContext: unknown;
    viewport: { width: number; height: number };
  }): { promise: Promise<void> };
}

let workerPromise: Promise<Worker> | null = null;

function ensureCanvasGlobals() {
  const target = globalThis as unknown as Record<string, unknown>;
  target.DOMMatrix ??= DOMMatrix;
  target.ImageData ??= ImageData;
  target.Path2D ??= Path2D;
}

/** Carpeta con spa.traineddata. Se instala una vez con `npm run ocr:setup`. */
export function ocrDataDir() {
  return process.env.OCR_LANG_PATH ?? join(process.cwd(), 'ocr-data');
}

export function ocrAvailable() {
  return existsSync(join(ocrDataDir(), 'spa.traineddata'));
}

/**
 * El idioma se lee de disco: tesseract.js, por defecto, lo bajaría de un CDN
 * la primera vez, y la aplicación no debe hacer pedidos de red a escondidas.
 */
function worker() {
  workerPromise ??= (async () => {
    if (!ocrAvailable()) {
      throw new Error(
        'OCR no disponible: falta spa.traineddata. Ejecutá "npm run ocr:setup" una vez (descarga ~3 MB) o definí OCR_LANG_PATH.',
      );
    }
    return createWorker('spa', 1, {
      langPath: ocrDataDir(),
      gzip: false,
      cacheMethod: 'none',
    });
  })();
  workerPromise.catch(() => {
    workerPromise = null;
  });
  return workerPromise;
}

export async function stopOcr() {
  if (!workerPromise) return;
  const current = await workerPromise;
  workerPromise = null;
  await current.terminate();
}

export async function readPageImage(page: unknown) {
  const renderable = page as RenderablePage;
  ensureCanvasGlobals();
  const viewport = renderable.getViewport({ scale: 2 });
  const canvas = createCanvas(
    Math.ceil(viewport.width),
    Math.ceil(viewport.height),
  );
  const context = canvas.getContext('2d');
  await renderable.render({ canvas: null, canvasContext: context, viewport })
    .promise;
  const png = canvas.toBuffer('image/png');
  const result = await (await worker()).recognize(png);
  return result.data.text
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}
