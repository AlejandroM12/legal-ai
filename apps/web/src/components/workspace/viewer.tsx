"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import { api, apiObjectUrl } from "@/lib/api";
import { Citation, PageRecord } from "@/lib/types";

export interface ViewerTarget {
  documentId: string;
  filename: string;
  page: number;
  pageCount: number | null;
  citation?: Citation;
}

export type ViewerTab = "pdf" | "text";

interface ViewerProps {
  target: ViewerTarget;
  tab: ViewerTab;
  onTab: (tab: ViewerTab) => void;
  onPage: (page: number) => void;
  onClose: () => void;
}

/** Visor del PDF original y del texto indexado de la página, con la cita resaltada. */
export function Viewer({ target, tab, onTab, onPage, onClose }: ViewerProps) {
  const [pdf, setPdf] = useState<{ documentId: string; url: string } | null>(null);
  const [pdfError, setPdfError] = useState("");
  const [pageData, setPageData] = useState<{ key: string; page: PageRecord } | null>(null);
  const [textError, setTextError] = useState("");
  const { documentId, page, pageCount } = target;

  useEffect(() => {
    let revoke: string | null = null;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reinicia el visor al cambiar de documento
    setPdfError("");
    apiObjectUrl(`/documents/${documentId}/file`)
      .then((url) => {
        if (cancelled) return URL.revokeObjectURL(url);
        revoke = url;
        setPdf({ documentId, url });
      })
      .catch((caught) => !cancelled && setPdfError((caught as Error).message));
    return () => {
      cancelled = true;
      if (revoke) URL.revokeObjectURL(revoke);
    };
  }, [documentId]);

  useEffect(() => {
    if (tab !== "text") return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga la página pedida
    setTextError("");
    api<PageRecord>(`/documents/${documentId}/pages/${page}`)
      .then((data) => !cancelled && setPageData({ key: `${documentId}:${page}`, page: data }))
      .catch((caught) => !cancelled && setTextError((caught as Error).message));
    return () => {
      cancelled = true;
    };
  }, [tab, documentId, page]);

  const loaded = pageData?.key === `${documentId}:${page}` ? pageData.page : null;
  const quote = target.citation && target.citation.page === page ? target.citation : null;
  const last = pageCount ?? undefined;

  return (
    <aside className="viewer" aria-label="Documento y fuentes">
      <div className="flex items-center gap-2 border-b border-[var(--line)] px-3 py-2">
        <p className="truncate-1 min-w-0 flex-1 text-sm font-medium" title={target.filename}>
          {target.filename}
        </p>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar el visor">
          <Icon name="x" />
        </button>
      </div>
      <div className="flex items-center gap-1 border-b border-[var(--line)] px-3 py-1.5">
        <button type="button" className="icon-btn" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Página anterior">
          <Icon name="chevronLeft" />
        </button>
        <label className="flex items-center gap-1 text-sm whitespace-nowrap">
          <span className="sr-only">Página</span>
          <input
            type="number"
            min={1}
            max={last}
            value={page}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (next >= 1 && (!last || next <= last)) onPage(next);
            }}
            className="field mt-0 w-16 px-2 py-1 text-center"
          />
          {last ? <span className="muted">de {last}</span> : null}
        </label>
        <button type="button" className="icon-btn" disabled={Boolean(last) && page >= (last ?? 0)} onClick={() => onPage(page + 1)} aria-label="Página siguiente">
          <Icon name="chevronRight" />
        </button>
        {loaded?.label && loaded.label !== String(page) ? (
          <span className="badge ml-auto">Página impresa {loaded.label}</span>
        ) : null}
      </div>
      <div className="tabs" role="tablist" aria-label="Vista">
        <button type="button" role="tab" className="tab" aria-selected={tab === "pdf"} onClick={() => onTab("pdf")}>
          PDF
        </button>
        <button type="button" role="tab" className="tab" aria-selected={tab === "text"} onClick={() => onTab("text")}>
          Texto indexado
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        {tab === "pdf" ? (
          pdfError ? (
            <p className="notice notice-danger m-3" role="alert">
              {pdfError}
            </p>
          ) : pdf && pdf.documentId === documentId ? (
            <iframe
              key={`${documentId}-${page}`}
              title={`${target.filename}, página ${page}`}
              src={`${pdf.url}#page=${page}&view=FitH&navpanes=0`}
              className="h-full w-full flex-1 border-0 bg-white"
            />
          ) : (
            <p className="muted p-3 text-sm">Cargando el PDF…</p>
          )
        ) : (
          <div className="scroll flex-1 p-4">
            {textError ? (
              <p className="notice notice-danger" role="alert">
                {textError}
              </p>
            ) : loaded ? (
              <>
                {loaded.ocr ? <p className="notice mb-3">Esta página se leyó con OCR: puede tener errores de reconocimiento.</p> : null}
                <p className="page-text">
                  <PageText text={loaded.text} quote={quote} />
                </p>
                <p className="muted mt-4 text-xs">
                  Es el texto extraído que se indexó, no el PDF. Si difiere, el PDF original manda.
                </p>
              </>
            ) : (
              <p className="muted text-sm">Cargando el texto…</p>
            )}
          </div>
        )}
      </div>
      {quote && tab === "text" ? (
        <p className="muted border-t border-[var(--line)] px-3 py-2 text-xs">
          La cita está resaltada. Para verla en su página original, abrí la pestaña <strong>PDF</strong>.
        </p>
      ) : null}
    </aside>
  );
}

function PageText({ text, quote }: { text: string; quote: Citation | null }) {
  if (!quote || quote.quoteStart === null || quote.quoteEnd === null) return <>{text}</>;
  return (
    <>
      {text.slice(0, quote.quoteStart)}
      <mark>{text.slice(quote.quoteStart, quote.quoteEnd)}</mark>
      {text.slice(quote.quoteEnd)}
    </>
  );
}
