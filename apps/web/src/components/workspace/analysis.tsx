"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { SourceCard } from "@/components/workspace/source-card";
import { api } from "@/lib/api";
import { analysisToMarkdown, downloadText } from "@/lib/export-report";
import { AnalysisResult, AnalysisToolInfo, Citation, DocumentRecord } from "@/lib/types";

interface AnalysisProps {
  readyDocuments: DocumentRecord[];
  selected: string[];
  onOpenCitation: (citation: Citation) => void;
}

/** Herramientas de análisis: reutilizan la recuperación y verifican cada cita. */
export function Analysis({ readyDocuments, selected, onOpenCitation }: AnalysisProps) {
  const [tools, setTools] = useState<AnalysisToolInfo[]>([]);
  const [toolId, setToolId] = useState("summary");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    api<AnalysisToolInfo[]>("/analysis/tools")
      .then(setTools)
      .catch((caught) => setError((caught as Error).message));
  }, []);

  const ids = selected.length > 0 ? selected : readyDocuments.map((document) => document.id);
  const tool = tools.find((item) => item.id === toolId);
  const blocked = ids.length === 0 || (tool?.needsMany && ids.length < 2);

  async function run() {
    setError("");
    setResult(null);
    setRunning(true);
    abort.current = new AbortController();
    try {
      setResult(
        await api<AnalysisResult>("/analysis", {
          method: "POST",
          body: JSON.stringify({ tool: toolId, documentIds: ids.slice(0, 6) }),
          signal: abort.current.signal,
        }),
      );
    } catch (caught) {
      if ((caught as Error).name !== "AbortError") setError((caught as Error).message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="scroll flex-1">
      <div className="thread">
        <h2 className="text-2xl">Análisis del documento</h2>
        <p className="muted mt-1 max-w-xl text-sm">
          Cada punto trae una cita textual verificada contra el documento. Los puntos que el modelo no puede respaldar se descartan.
        </p>

        <fieldset className="mt-4 grid gap-2 sm:grid-cols-2">
          <legend className="sr-only">Herramienta</legend>
          {tools.map((item) => (
            <label key={item.id} className="panel flex cursor-pointer gap-2 p-3 has-[:checked]:border-[var(--ink)]">
              <input type="radio" name="tool" className="mt-1" checked={toolId === item.id} onChange={() => setToolId(item.id)} />
              <span>
                <span className="block text-sm font-medium">{item.title}</span>
                <span className="muted block text-xs">{item.description}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          {running ? (
            <button type="button" className="btn btn-secondary" onClick={() => abort.current?.abort()}>
              <Icon name="stop" size={14} /> Cancelar
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={run} disabled={Boolean(blocked)}>
              Ejecutar
            </button>
          )}
          <span className="muted text-sm" role="status">
            {running
              ? "Analizando con el modelo local. Puede tardar uno o dos minutos."
              : tool?.needsMany && ids.length < 2
                ? "Elegí al menos dos documentos en “Consultando”."
                : `Sobre ${ids.length} documento${ids.length === 1 ? "" : "s"}.`}
          </span>
        </div>

        {error ? (
          <p className="notice notice-danger mt-4" role="alert">
            {error}
          </p>
        ) : null}

        {result ? (
          <section className="mt-6" aria-label={`Resultado: ${result.title}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xl">{result.title}</h3>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={result.items.length === 0}
                  onClick={() => downloadText(`${result.tool}-informe.md`, analysisToMarkdown(result))}
                >
                  <Icon name="download" size={13} /> Exportar informe
                </button>
              </div>
            </div>
            <p className="notice mt-3">{result.disclaimer}</p>
            {result.note ? <p className="muted mt-3 text-sm">{result.note}</p> : null}
            <ol className="mt-4 space-y-5">
              {result.items.map((item, index) => (
                <li key={`${item.label}-${index}`}>
                  <p className="font-medium">
                    {index + 1}. {item.label}
                  </p>
                  <p className="mt-1">{item.detail}</p>
                  <ul className="sources">
                    {item.citations.map((citation, position) => (
                      <SourceCard key={`${citation.chunkId}-${position}`} citation={citation} onOpen={onOpenCitation} />
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
            {result.dropped > 0 ? (
              <p className="muted mt-4 text-xs">
                Se descartaron {result.dropped} punto{result.dropped === 1 ? "" : "s"} propuesto{result.dropped === 1 ? "" : "s"} por el modelo por no tener una cita verificable.
              </p>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}
