"use client";

import "pdfjs-dist/web/pdf_viewer.css";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { FormEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { OpenedPdf, PdfSource, openPdf, pageText } from "@/lib/pdf";
import { TextRange, countInItems, locateInItems } from "@/lib/pdf-highlight";

/** Resultado de ubicar la cita sobre el PDF original. */
export type CiteStatus = "none" | "found" | "not-found" | "no-text";

interface PdfViewProps {
  documentId: string;
  page: number;
  onPage: (page: number) => void;
  onPageCount: (count: number) => void;
  /** Texto de la cita a marcar en la página actual, si corresponde. */
  quote: string | null;
  /** De dónde salen los bytes del PDF; por defecto, la API (el modo demo usa un archivo estático). */
  source?: PdfSource;
}

interface Hit {
  page: number;
  occurrence: number;
}

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

/**
 * PDF original dibujado con pdf.js: la imagen de la página más su capa de
 * texto real. La cita se marca solo si se la encuentra en esa capa; si no, se
 * muestra la página sin marcar y se explica por qué.
 */
export function PdfView({ documentId, page, onPage, onPageCount, quote, source }: PdfViewProps) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [width, setWidth] = useState(0);
  const [status, setStatus] = useState<CiteStatus>("none");
  const [term, setTerm] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [active, setActive] = useState(0);
  const [searching, setSearching] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const itemsCache = useRef(new Map<number, string[]>());

  useEffect(() => {
    let cancelled = false;
    let opened: OpenedPdf | null = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reinicia el visor al cambiar de documento
    setError("");
    setPdf(null);
    setHits(null);
    itemsCache.current.clear();
    openPdf(documentId, source)
      .then((result) => {
        if (cancelled) return void result.close();
        opened = result;
        setPdf(result.doc);
        onPageCount(result.doc.numPages);
      })
      .catch((caught) => !cancelled && setError((caught as Error).message || "No se pudo abrir el PDF."));
    return () => {
      cancelled = true;
      void opened?.close();
    };
  }, [documentId, onPageCount, source]);

  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setWidth(node.clientWidth));
    observer.observe(node);
    setWidth(node.clientWidth);
    return () => observer.disconnect();
  }, []);

  const items = useCallback(
    async (doc: PDFDocumentProxy, number: number) => {
      const cached = itemsCache.current.get(number);
      if (cached) return cached;
      const { strings } = await pageText(doc, number);
      itemsCache.current.set(number, strings);
      return strings;
    },
    [],
  );

  async function search(event: FormEvent) {
    event.preventDefault();
    if (!pdf || term.trim().length < 2) return;
    setSearching(true);
    const found: Hit[] = [];
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const count = countInItems(await items(pdf, number), term);
      for (let occurrence = 0; occurrence < count; occurrence += 1) found.push({ page: number, occurrence });
    }
    setSearching(false);
    setHits(found);
    setActive(0);
    if (found[0]) onPage(found[0].page);
  }

  function step(direction: 1 | -1) {
    if (!hits?.length) return;
    const next = (active + direction + hits.length) % hits.length;
    setActive(next);
    onPage(hits[next].page);
  }

  const activeHit = hits?.[active];
  const searchOnPage = hits?.filter((hit) => hit.page === page).length ?? 0;
  const scale = zoom === "fit" ? undefined : zoom;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--line)] px-3 py-1.5">
        <button type="button" className="icon-btn" onClick={() => setZoom(nextZoom(zoom, width, -1))} aria-label="Alejar">
          <Icon name="minus" />
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm min-w-14 tabular-nums"
          onClick={() => setZoom("fit")}
          aria-label="Ajustar al ancho de la pantalla"
          title="Ajustar al ancho"
        >
          {zoom === "fit" ? "Ajustar" : `${Math.round(zoom * 100)} %`}
        </button>
        <button type="button" className="icon-btn" onClick={() => setZoom(nextZoom(zoom, width, 1))} aria-label="Acercar">
          <Icon name="plus" />
        </button>
        <form onSubmit={search} className="ml-auto flex items-center gap-1" role="search">
          <label className="sr-only" htmlFor="pdf-search">
            Buscar en el documento
          </label>
          <input
            id="pdf-search"
            type="search"
            value={term}
            onChange={(event) => {
              setTerm(event.target.value);
              setHits(null);
            }}
            placeholder="Buscar en el PDF"
            className="field mt-0 w-36 px-2 py-1 text-sm"
          />
          <button type="submit" className="icon-btn" aria-label="Buscar" disabled={searching || term.trim().length < 2}>
            <Icon name="search" />
          </button>
        </form>
      </div>
      {hits || searching ? (
        <div className="flex items-center gap-1 border-b border-[var(--line)] px-3 py-1 text-sm" role="status">
          {searching ? (
            <span className="muted">Buscando…</span>
          ) : hits && hits.length > 0 ? (
            <>
              <span>
                Resultado {active + 1} de {hits.length}
                {activeHit ? ` · pág. ${activeHit.page}` : ""}
              </span>
              <button type="button" className="icon-btn ml-auto" onClick={() => step(-1)} aria-label="Resultado anterior">
                <Icon name="chevronLeft" />
              </button>
              <button type="button" className="icon-btn" onClick={() => step(1)} aria-label="Resultado siguiente">
                <Icon name="chevronRight" />
              </button>
            </>
          ) : (
            <span className="muted">Sin resultados para «{term}». Un PDF escaneado no tiene texto para buscar.</span>
          )}
        </div>
      ) : null}
      {quote && status === "not-found" ? (
        <p className="notice m-2" role="status">
          No pude ubicar la cita exacta sobre el PDF (suele pasar con columnas, tablas o guiones de fin de línea). Se muestra la
          página sin marcar; la cita está resaltada en la pestaña «Texto indexado».
        </p>
      ) : null}
      {quote && status === "no-text" ? (
        <p className="notice m-2" role="status">
          Esta página es una imagen escaneada, sin texto seleccionable: no puedo marcar la cita sobre ella. La cita está en la
          pestaña «Texto indexado» (leída con OCR, puede tener errores).
        </p>
      ) : null}
      <div ref={scroller} className="pdf-scroll" data-testid="pdf-scroll">
        {error ? (
          <p className="notice notice-danger m-3" role="alert">
            {error}
          </p>
        ) : pdf ? (
          <PdfPage
            pdf={pdf}
            page={page}
            scale={scale}
            availableWidth={width}
            quote={quote}
            search={hits && hits.length > 0 ? term : ""}
            activeOccurrence={activeHit && activeHit.page === page ? activeHit.occurrence : -1}
            hitsOnPage={searchOnPage}
            onStatus={setStatus}
          />
        ) : (
          <p className="muted p-3 text-sm">Cargando el PDF…</p>
        )}
      </div>
    </div>
  );
}

function nextZoom(current: number | "fit", width: number, direction: 1 | -1) {
  const base = current === "fit" ? (width > 0 ? Math.min(1.5, Math.max(0.5, width / 612)) : 1) : current;
  const index = ZOOMS.findIndex((zoom) => zoom >= base - 0.001);
  const from = index < 0 ? ZOOMS.length - 1 : index;
  return ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, from + direction))];
}

interface PdfPageProps {
  pdf: PDFDocumentProxy;
  page: number;
  scale: number | undefined;
  availableWidth: number;
  quote: string | null;
  search: string;
  activeOccurrence: number;
  hitsOnPage: number;
  onStatus: (status: CiteStatus) => void;
}

interface Layer {
  divs: HTMLElement[];
  /** Texto de cada fragmento en orden de pdf.js; order lo pone en orden de lectura. */
  strings: string[];
  order: number[];
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
  kind: "cite" | "hit" | "active";
}

function PdfPage({ pdf, page, scale, availableWidth, quote, search, activeOccurrence, hitsOnPage, onStatus }: PdfPageProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const textLayer = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const [layer, setLayer] = useState<Layer | null>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [failure, setFailure] = useState("");

  useEffect(() => {
    if (availableWidth <= 0) return;
    let cancelled = false;
    let cancel: (() => void) | null = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- se vuelve a dibujar al cambiar página o zoom
    setLayer(null);
    setFailure("");
    (async () => {
      const lib = await import("pdfjs-dist");
      const pdfPage = await pdf.getPage(page);
      if (cancelled) return;
      const natural = pdfPage.getViewport({ scale: 1 });
      const effective = scale ?? Math.min(2.5, Math.max(0.4, (availableWidth - 24) / natural.width));
      const viewport = pdfPage.getViewport({ scale: effective });
      const ratio = window.devicePixelRatio || 1;
      const target = canvas.current;
      const text = textLayer.current;
      if (!target || !text) return;
      target.width = Math.floor(viewport.width * ratio);
      target.height = Math.floor(viewport.height * ratio);
      target.style.width = `${Math.floor(viewport.width)}px`;
      target.style.height = `${Math.floor(viewport.height)}px`;
      setSize({ width: Math.floor(viewport.width), height: Math.floor(viewport.height) });
      const task = pdfPage.render({
        canvas: target,
        viewport,
        transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
      });
      text.replaceChildren();
      text.style.setProperty("--total-scale-factor", String(effective));
      const read = await pageText(pdf, page);
      if (cancelled) return;
      const textRender = new lib.TextLayer({
        textContentSource: read.content,
        container: text,
        viewport,
      });
      cancel = () => {
        task.cancel();
        textRender.cancel();
      };
      try {
        await Promise.all([task.promise, textRender.render()]);
      } catch (caught) {
        if (!cancelled && (caught as { name?: string }).name !== "RenderingCancelledException") {
          setFailure("No se pudo dibujar esta página.");
        }
        return;
      }
      if (!cancelled) {
        setLayer({ divs: textRender.textDivs, strings: textRender.textContentItemsStr, order: read.order });
      }
    })().catch(() => !cancelled && setFailure("No se pudo dibujar esta página."));
    return () => {
      cancelled = true;
      cancel?.();
    };
  }, [pdf, page, scale, availableWidth]);

  // Calcula las marcas a partir de la capa de texto ya dibujada.
  useEffect(() => {
    const frame = holder.current;
    if (!layer || !frame) return;
    const origin = frame.getBoundingClientRect();
    const next: Box[] = [];
    const draw = (ranges: TextRange[] | null, kind: Box["kind"]) => {
      for (const range of ranges ?? []) {
        // range.item está en orden de lectura; el div, en el orden de pdf.js.
        const node = layer.divs[layer.order[range.item]]?.firstChild;
        if (!node || node.nodeType !== Node.TEXT_NODE) continue;
        const length = (node as Text).data.length;
        const selection = document.createRange();
        selection.setStart(node, Math.min(range.start, length));
        selection.setEnd(node, Math.min(range.end, length));
        for (const rect of selection.getClientRects()) {
          if (rect.width < 1 || rect.height < 1) continue;
          next.push({ left: rect.left - origin.left, top: rect.top - origin.top, width: rect.width, height: rect.height, kind });
        }
      }
    };

    const ordered = layer.order.map((index) => layer.strings[index]);
    const hasText = layer.strings.some((text) => text.trim().length > 0);
    let citeStatus: CiteStatus = "none";
    if (quote) {
      if (!hasText) citeStatus = "no-text";
      else if (layer.divs.length !== layer.strings.length) citeStatus = "not-found";
      else {
        const ranges = locateInItems(ordered, quote);
        citeStatus = ranges ? "found" : "not-found";
        draw(ranges, "cite");
      }
    }
    if (search && layer.divs.length === layer.strings.length) {
      for (let occurrence = 0; occurrence < hitsOnPage; occurrence += 1) {
        draw(locateInItems(ordered, search, occurrence), occurrence === activeOccurrence ? "active" : "hit");
      }
    }
    setBoxes(next);
    onStatus(citeStatus);
    const first = next.find((box) => box.kind === "cite") ?? next.find((box) => box.kind === "active");
    if (first) {
      requestAnimationFrame(() =>
        holder.current?.querySelector(`[data-first="1"]`)?.scrollIntoView({ block: "center", behavior: "auto" }),
      );
    }
  }, [layer, quote, search, activeOccurrence, hitsOnPage, onStatus]);

  const firstIndex = boxes.findIndex((box) => box.kind === "cite" || box.kind === "active");

  return (
    <div className="pdf-page-wrap">
      <div ref={holder} className="pdf-page" style={{ width: size.width || undefined, height: size.height || undefined }}>
        <canvas ref={canvas} role="img" aria-label={`Página ${page} del documento`} />
        <div ref={textLayer} className="textLayer" />
        <div className="pdf-marks" aria-hidden="true">
          {boxes.map((box, index) => (
            <span
              key={index}
              className={`pdf-mark pdf-mark-${box.kind}`}
              data-mark={box.kind}
              data-first={index === firstIndex ? "1" : undefined}
              style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
            />
          ))}
        </div>
      </div>
      {failure ? (
        <p className="notice notice-danger m-3" role="alert">
          {failure}
        </p>
      ) : null}
    </div>
  );
}
