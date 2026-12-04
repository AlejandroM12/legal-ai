"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { REPO_URL } from "@/components/public-header";
import { Message } from "@/components/workspace/message";
import { Viewer, ViewerTarget } from "@/components/workspace/viewer";
import { DemoData, DemoEntry } from "@/lib/demo";
import { Citation, MessageRecord } from "@/lib/types";

const noop = () => undefined;
const demoOnly = process.env.NEXT_PUBLIC_DEMO_ONLY === "1";

function asMessage(entry: DemoEntry): MessageRecord {
  return {
    id: entry.id,
    role: "assistant",
    content: entry.answer.content,
    citations: entry.answer.citations,
    abstained: entry.answer.abstained,
    verification: entry.answer.verification,
    warnings: entry.answer.warnings,
    traceId: null,
  };
}

/**
 * Recorrido sin cuenta y sin Ollama. Cada respuesta fue generada una vez con la app
 * real y se guardó; acá solo se muestra. No hay entrada libre porque no hay IA que la conteste.
 */
export function DemoApp() {
  const [data, setData] = useState<DemoData | null>(null);
  const [failed, setFailed] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<ViewerTarget | null>(null);
  const [activeChunk, setActiveChunk] = useState<string | null>(null);

  useEffect(() => {
    fetch("/demo/qa.json")
      .then((response) => (response.ok ? (response.json() as Promise<DemoData>) : Promise.reject()))
      .then(setData)
      .catch(() => setFailed(true));
  }, []);

  const entry = useMemo(() => data?.entries.find((item) => item.id === activeId) ?? null, [data, activeId]);
  const fileUrl = viewer ? `/demo/${viewer.documentId}` : null;
  const source = useCallback(async () => {
    if (!fileUrl) throw new Error("Sin documento");
    const response = await fetch(fileUrl);
    if (!response.ok) throw new Error("No se pudo cargar el PDF de la demostración.");
    return new Uint8Array(await response.arrayBuffer());
  }, [fileUrl]);

  function openCitation(citation: Citation) {
    const doc = data?.documents.find((item) => item.file === citation.filename);
    setActiveChunk(citation.chunkId);
    setViewer({ documentId: citation.filename, filename: doc?.title ?? citation.filename, page: citation.page, pageCount: doc?.pages ?? null, citation });
  }

  if (failed) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <p className="notice notice-danger" role="alert">
          No se pudieron cargar los datos de la demostración.
        </p>
      </main>
    );
  }
  if (!data) return <main className="mx-auto max-w-3xl px-4 py-10" aria-busy="true" />;

  const recorded = new Date(data.recordedAt).toLocaleDateString("es-AR", { day: "numeric", month: "long", year: "numeric" });

  return (
    <main className="mx-auto max-w-6xl px-4 pb-16">
      <div className="notice mt-2" role="note">
        <p>
          <strong>Modo demostración.</strong> Las respuestas de abajo fueron generadas <strong>una sola vez</strong> con la app real (modelo{" "}
          <strong>{data.chatModel}</strong>, embeddings {data.embeddingModel}, en {data.hardware}, el {recorded}) y se muestran pregrabadas.{" "}
          <strong>En esta página no se está ejecutando ninguna IA</strong>: por eso no hay un campo para escribir preguntas. Los documentos son
          ficticios.
        </p>
      </div>
      <h1 className="mt-6 text-3xl">Probá el recorrido sin instalar nada</h1>
      <p className="muted mt-2 max-w-2xl">
        Elegí una pregunta, mirá la respuesta con su cita textual y abrí el PDF original para ver la frase marcada en su página. Para preguntar
        libremente sobre tus propios documentos, instalá la aplicación con Ollama (ver el README).
      </p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <section aria-labelledby="demo-preguntas">
          <h2 id="demo-preguntas" className="eyebrow">
            Preguntas pregrabadas
          </h2>
          <ul className="mt-2 grid gap-1">
            {data.entries.map((item) => (
              <li key={item.id}>
                <button type="button" className="row" aria-current={item.id === activeId} onClick={() => setActiveId(item.id)}>
                  <span className="grow text-left">{item.question}</span>
                </button>
              </li>
            ))}
          </ul>
          <h2 className="eyebrow mt-6">Documentos (ficticios)</h2>
          <ul className="mt-2 grid gap-1 text-sm">
            {data.documents.map((doc) => (
              <li key={doc.file}>
                <button
                  type="button"
                  className="row"
                  onClick={() => setViewer({ documentId: doc.file, filename: doc.title, page: 1, pageCount: doc.pages })}
                >
                  <span className="grow text-left">{doc.title}</span>
                  <span className="muted text-xs">{doc.pages} pág.</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section aria-live="polite" aria-label="Respuesta">
          {entry ? (
            <>
              <p className="msg-user">{entry.question}</p>
              <p className="label-line mt-3">
                <span className="badge badge-warn">Respuesta pregrabada, no generada ahora</span>
                <span className="muted text-xs">
                  Tardó {Math.round(entry.recordedSeconds)} s cuando se grabó ({data.hardware}).
                </span>
              </p>
              <Message message={asMessage(entry)} isLast={false} busy={false} activeChunk={activeChunk} onOpenCitation={openCitation} onRegenerate={noop} />
            </>
          ) : (
            <p className="muted">Elegí una pregunta de la lista.</p>
          )}
          <form className="mt-6" onSubmit={(event) => event.preventDefault()}>
            <label className="eyebrow" htmlFor="demo-input">
              Tu pregunta
            </label>
            <input id="demo-input" className="field" disabled placeholder="Desactivado en la demostración: no hay IA conectada" />
            <p className="muted mt-1 text-xs">
              Para escribir tus propias preguntas necesitás la aplicación instalada con Ollama.{" "}
              {demoOnly ? (
                <a href={REPO_URL} className="underline" rel="noopener noreferrer">
                  Ver el código y la instalación en GitHub
                </a>
              ) : (
                <Link href="/register" className="underline">
                  Crear una cuenta local
                </Link>
              )}
              .
            </p>
          </form>
        </section>
      </div>

      <p className="muted mt-10 text-xs">
        Proyecto de portfolio ·{" "}
        <a href={REPO_URL} className="underline" rel="noopener noreferrer">
          código en GitHub
        </a>
      </p>

      {viewer ? (
        <div className="demo-viewer">
          <Viewer
            target={viewer}
            tab="pdf"
            onTab={noop}
            onPage={(page) => setViewer({ ...viewer, page })}
            onClose={() => setViewer(null)}
            source={source}
          />
        </div>
      ) : null}
    </main>
  );
}
