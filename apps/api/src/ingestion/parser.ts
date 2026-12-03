import { dirname, join } from 'path';
import { PageText } from './chunker';
import { readPageImage } from './ocr';
import { readingOrder } from './reading-order';

const MIN_TEXT_CHARS = 40;
// "5", "Página 5", "Pág. 5 de 20", "5/20", "- 5 -", "[5]", "Folio 5".
const PAGE_NUMBER_LINE =
  /^[-–—[(]?\s*(?:(?:p[aá]g(?:ina)?|folio|foja|fs)\.?\s*(\d{1,4})|(\d{1,3}))(?:\s*(?:de|\/)\s*\d{1,4})?\s*[-–—\])]?$/i;

export interface ParseOptions {
  /** Páginas máximas que se aceptan; más allá falla con un mensaje claro. */
  maxPages?: number;
  /** Páginas máximas que se leen con OCR. */
  maxOcrPages?: number;
}

interface TextItem {
  str: string;
  hasEOL?: boolean;
  transform?: number[];
  width?: number;
}

function standardFontsUrl() {
  const root = dirname(require.resolve('pdfjs-dist/package.json'));
  return join(root, 'standard_fonts') + '/';
}

/** Une los fragmentos de texto conservando los saltos de línea del PDF. */
export function joinItems(items: unknown[], pageWidth = 0): string {
  let out = '';
  let lastY: number | null = null;
  for (const raw of orderedItems(items, pageWidth)) {
    const item = raw as Partial<TextItem>;
    if (typeof item.str !== 'string') continue;
    const y = item.transform?.[5];
    if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 2) {
      if (!out.endsWith('\n')) out += '\n';
    } else if (out && !out.endsWith('\n') && !out.endsWith(' ')) {
      out += ' ';
    }
    out += item.str;
    if (y !== undefined) lastY = y;
    if (item.hasEOL) {
      out += '\n';
      lastY = null;
    }
  }
  return tidy(out);
}

/** Reordena los fragmentos si la página tiene dos columnas (ver reading-order.ts). */
function orderedItems(items: unknown[], pageWidth: number): unknown[] {
  if (pageWidth <= 0) return items;
  const texts = items.filter(
    (raw) => typeof (raw as Partial<TextItem>).str === 'string',
  ) as TextItem[];
  const order = readingOrder(
    texts.map((item) => ({
      text: item.str,
      x: item.transform?.[4] ?? 0,
      y: item.transform?.[5] ?? 0,
      width: item.width ?? 0,
    })),
    pageWidth,
  );
  return order.map((index) => texts[index]);
}

/** Colapsa espacios dentro de cada línea y quita líneas vacías repetidas. */
export function tidy(text: string): string {
  return text
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter((line, index, lines) => line || (lines[index - 1] ?? '') !== '')
    .join('\n')
    .trim();
}

/**
 * Numeración impresa: una línea que es solo un número ("5", "Página 5",
 * "5 de 20") entre las últimas o primeras líneas. Se separa del texto para
 * no ensuciar los fragmentos. No siempre existe; en ese caso queda null.
 */
export function extractPageLabel(text: string): {
  text: string;
  label: string | null;
} {
  const lines = text.split('\n');
  const last = lines.length - 1;
  const candidates = [last, last - 1, last - 2, 0, 1].filter(
    (index) => index >= 0 && index <= last,
  );
  for (const index of new Set(candidates)) {
    const match = PAGE_NUMBER_LINE.exec(lines[index]?.trim() ?? '');
    if (match) {
      return {
        text: lines
          .filter((_, i) => i !== index)
          .join('\n')
          .trim(),
        label: match[1] ?? match[2],
      };
    }
  }
  return { text, label: null };
}

/** Quita encabezados y pies que se repiten en la mayoría de las páginas. */
export function stripRepeatedLines(pages: PageText[]): PageText[] {
  if (pages.length < 4) return pages;
  const counts = new Map<string, number>();
  for (const page of pages) {
    for (const line of new Set(page.text.split('\n').map((l) => l.trim()))) {
      if (line.length > 3) counts.set(line, (counts.get(line) ?? 0) + 1);
    }
  }
  const limit = Math.ceil(pages.length * 0.6);
  const repeated = new Set(
    [...counts].filter(([, n]) => n >= limit).map(([line]) => line),
  );
  if (repeated.size === 0) return pages;
  return pages.map((page) => ({
    ...page,
    text: page.text
      .split('\n')
      .filter((line) => !repeated.has(line.trim()))
      .join('\n')
      .trim(),
  }));
}

export async function parsePdf(
  buffer: Buffer,
  options: ParseOptions = {},
): Promise<PageText[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loading = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    standardFontDataUrl: standardFontsUrl(),
    verbosity: 0,
  });
  const document = await loading.promise;
  const maxPages = options.maxPages ?? 1000;
  if (document.numPages > maxPages) {
    await loading.destroy();
    throw new Error(
      `El PDF tiene ${document.numPages} páginas y el máximo configurado es ${maxPages}.`,
    );
  }
  const maxOcr = options.maxOcrPages ?? 80;
  let ocrDone = 0;
  let ocrFailure: string | null = null;
  const pages: PageText[] = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    // Las páginas giradas no se reordenan: sus coordenadas están rotadas.
    const width =
      page.rotate % 180 === 0 ? page.getViewport({ scale: 1 }).width : 0;
    const extracted = joinItems(content.items, width);
    let text = extracted;
    let ocr = false;
    if (extracted.length < MIN_TEXT_CHARS && ocrDone < maxOcr) {
      ocrDone += 1;
      const recognized = await textOrOcr(page, extracted, (message) => {
        ocrFailure = message;
      });
      ocr = recognized.length > extracted.length;
      text = recognized;
    }
    const { text: body, label } = extractPageLabel(text);
    pages.push({ page: pageNumber, text: body, label, ocr });
  }
  await loading.destroy();
  // Un escaneo sin OCR disponible no es "un PDF sin texto": se dice qué falta.
  if (ocrFailure && pages.every((page) => !page.text.trim())) {
    throw new Error(ocrFailure);
  }
  return stripRepeatedLines(pages);
}

async function textOrOcr(
  page: unknown,
  extracted: string,
  onFailure: (message: string) => void,
) {
  try {
    const recognized = await readPageImage(page);
    return recognized.length > extracted.length ? recognized : extracted;
  } catch (error) {
    onFailure((error as Error).message);
    return extracted;
  }
}
