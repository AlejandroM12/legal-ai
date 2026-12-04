import type { PDFDocumentProxy, PDFDocumentLoadingTask } from "pdfjs-dist";
import type { TextContent, TextItem } from "pdfjs-dist/types/src/display/api";
import { apiBytes } from "@/lib/api";
import { readingOrder } from "@/lib/reading-order";

type PdfJs = typeof import("pdfjs-dist");

let loading: Promise<PdfJs> | null = null;

/** pdf.js solo se carga en el navegador y cuando se abre un documento. */
export function loadPdfJs() {
  loading ??= import("pdfjs-dist").then((lib) => {
    // El worker y los recursos se sirven desde el mismo origen (ver scripts/copy-pdfjs.mjs).
    lib.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
    return lib;
  });
  return loading;
}

export interface OpenedPdf {
  doc: PDFDocumentProxy;
  /** Libera el worker y la memoria del documento. */
  close: () => Promise<void>;
}

/** Fuente de los bytes del PDF: por defecto, la API con la sesión del usuario. */
export type PdfSource = () => Promise<Uint8Array>;

/** Descarga el PDF original (de la API o de la fuente indicada) y lo abre. */
export async function openPdf(documentId: string, source?: PdfSource): Promise<OpenedPdf> {
  const [lib, data] = await Promise.all([loadPdfJs(), (source ?? (() => apiBytes(`/documents/${documentId}/file`)))()]);
  const task: PDFDocumentLoadingTask = lib.getDocument({
    data,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    wasmUrl: "/pdfjs/wasm/",
    iccUrl: "/pdfjs/iccs/",
  });
  return { doc: await task.promise, close: () => task.destroy() };
}

export interface PageText {
  /** Texto de cada fragmento, en orden de lectura. */
  strings: string[];
  /** order[i]: índice del fragmento (en el orden de pdf.js) que ocupa el lugar i. */
  order: number[];
}

/** Ordena los fragmentos de una página como lo hace la API al indexarla. */
export async function pageText(pdf: PDFDocumentProxy, number: number): Promise<PageText & { content: TextContent }> {
  const page = await pdf.getPage(number);
  const content = await page.getTextContent();
  const items = content.items.filter((item): item is TextItem => "str" in item);
  const width = page.rotate % 180 === 0 ? page.getViewport({ scale: 1 }).width : 0;
  const order = readingOrder(
    items.map((item) => ({ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width })),
    width,
  );
  return { strings: order.map((index) => items[index].str), order, content };
}
