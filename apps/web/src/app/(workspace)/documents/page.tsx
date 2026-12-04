"use client";

import Link from "next/link";
import { FormEvent, useMemo, useRef, useState } from "react";
import { useDocuments } from "@/hooks/use-documents";
import { api } from "@/lib/api";
import { formatBytes, formatDate, stageLabel, statusLabel } from "@/lib/status";
import { DocumentRecord } from "@/lib/types";

interface SearchHit {
  chunkId: string;
  documentId: string;
  filename: string;
  page: number;
  text: string;
}

export default function DocumentsPage() {
  const { documents, loaded, error, setError, reload } = useDocuments();
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState("");
  const [note, setNote] = useState("");
  const [over, setOver] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const visible = useMemo(
    () =>
      documents.filter(
        (document) =>
          document.filename.toLowerCase().includes(filter.trim().toLowerCase()) && (!status || document.status === status),
      ),
    [documents, filter, status],
  );
  const stale = documents.filter((document) => document.stale).length;

  async function upload(files: File[]) {
    setError("");
    const notes: string[] = [];
    for (const [index, file] of files.entries()) {
      setNote(`Subiendo ${index + 1} de ${files.length}: ${file.name}`);
      const form = new FormData();
      form.append("file", file);
      try {
        const saved = await api<DocumentRecord>("/documents", { method: "POST", body: form });
        if (saved.duplicate) notes.push(`${file.name} ya estaba cargado.`);
      } catch (caught) {
        notes.push(`${file.name}: ${(caught as Error).message}`);
      }
      await reload();
    }
    setNote(notes.length ? notes.join(" ") : "Subida lista. Se indexa en segundo plano.");
  }

  async function act(document: DocumentRecord, action: "rename" | "delete" | "retry") {
    setError("");
    try {
      if (action === "rename") {
        const name = window.prompt("Nuevo nombre del documento", document.filename);
        if (!name || name === document.filename) return;
        await api(`/documents/${document.id}`, { method: "PATCH", body: JSON.stringify({ filename: name }) });
      } else if (action === "delete") {
        if (!window.confirm(`¿Eliminar “${document.filename}” y todos sus datos indexados? No se puede deshacer.`)) return;
        await api(`/documents/${document.id}`, { method: "DELETE" });
      } else {
        await api(`/documents/${document.id}/reprocess`, { method: "POST" });
      }
      await reload();
    } catch (caught) {
      setError((caught as Error).message);
    }
  }

  async function reindexStale() {
    try {
      const result = await api<{ queued: number }>("/documents/reindex-stale", { method: "POST" });
      setNote(`${result.queued} documento(s) en cola para reindexar.`);
      await reload();
    } catch (caught) {
      setError((caught as Error).message);
    }
  }

  async function search(event: FormEvent) {
    event.preventDefault();
    if (!query.trim()) return;
    setError("");
    try {
      setHits(await api<SearchHit[]>("/search", { method: "POST", body: JSON.stringify({ query }) }));
    } catch (caught) {
      setError((caught as Error).message);
    }
  }

  return (
    <main className="scroll flex-1" tabIndex={0}>
      <div className="mx-auto max-w-5xl px-4 py-6">
        <h1 className="text-3xl">Documentos</h1>
        <p className="muted mt-1 max-w-2xl">Tu biblioteca. Los PDF y sus datos derivados viven solo en esta computadora; eliminar un documento borra también sus vectores y fragmentos.</p>

        <div
          className="dropzone mt-5 p-6"
          data-over={over}
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setOver(false);
            const files = [...event.dataTransfer.files].filter((file) => file.name.toLowerCase().endsWith(".pdf"));
            if (files.length) void upload(files);
          }}
        >
          Arrastrá uno o varios PDF acá o{" "}
          <button type="button" className="underline" onClick={() => input.current?.click()}>
            elegí archivos
          </button>
          <input
            ref={input}
            type="file"
            multiple
            hidden
            accept="application/pdf,.pdf"
            aria-label="Elegir archivos PDF"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = "";
              if (files.length) void upload(files);
            }}
          />
        </div>
        <p role="status" className="muted mt-2 min-h-5 text-sm">
          {note}
        </p>
        {error ? (
          <p className="notice notice-danger mt-2" role="alert">
            {error}
          </p>
        ) : null}
        {stale > 0 ? (
          <p className="notice mt-3">
            {stale} documento(s) se indexaron con otro modelo de embeddings y conviene reindexarlos.{" "}
            <button type="button" className="underline" onClick={reindexStale}>
              Reindexar ahora
            </button>
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap gap-2">
          <label className="min-w-48 flex-1">
            <span className="sr-only">Buscar por nombre</span>
            <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filtrar por nombre" className="field mt-0" />
          </label>
          <label>
            <span className="sr-only">Estado</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)} className="field mt-0">
              <option value="">Todos los estados</option>
              {Object.entries(statusLabel).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="panel mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="muted border-b border-[var(--line)] text-xs uppercase">
              <tr>
                <th className="p-3 font-normal">Nombre</th>
                <th className="p-3 font-normal">Estado</th>
                <th className="p-3 font-normal">Páginas</th>
                <th className="p-3 font-normal">Tamaño</th>
                <th className="p-3 font-normal">Subido</th>
                <th className="p-3 font-normal">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {loaded && visible.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted p-4">
                    {documents.length === 0 ? "No hay documentos. Subí un PDF para empezar." : "Sin coincidencias."}
                  </td>
                </tr>
              ) : null}
              {visible.map((document) => (
                <tr key={document.id} className="border-b border-[var(--line)] last:border-0">
                  <td className="max-w-72 p-3">
                    {document.status === "PROCESSED" ? (
                      <Link href={`/workspace?doc=${document.id}`} className="truncate-1 block underline-offset-2 hover:underline" title={document.filename}>
                        {document.filename}
                      </Link>
                    ) : (
                      <span className="truncate-1 block" title={document.filename}>
                        {document.filename}
                      </span>
                    )}
                    {document.errorMessage ? <span className="text-xs text-[var(--danger)]">{document.errorMessage}</span> : null}
                  </td>
                  <td className="p-3">
                    <span className={document.status === "PROCESSED" ? "badge badge-ok" : document.status === "FAILED" ? "badge badge-danger" : "badge"}>
                      {document.status === "PROCESSING" || document.status === "UPLOADED"
                        ? `${stageLabel[document.stage ?? "queued"] ?? statusLabel[document.status]} ${document.progress}%`
                        : statusLabel[document.status]}
                    </span>
                    {document.stale ? <span className="badge badge-warn ml-1">Reindexar</span> : null}
                  </td>
                  <td className="p-3">
                    {document.pageCount ?? "—"}
                    {document.ocrPages > 0 ? <span className="muted text-xs"> · OCR {document.ocrPages}</span> : null}
                  </td>
                  <td className="p-3 whitespace-nowrap">{formatBytes(document.size)}</td>
                  <td className="p-3 whitespace-nowrap">{formatDate(document.createdAt)}</td>
                  <td className="p-3 text-right whitespace-nowrap">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => act(document, "rename")}>
                      Renombrar
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => act(document, "retry")}>
                      {document.status === "FAILED" ? "Reintentar" : "Reindexar"}
                    </button>
                    <button type="button" className="btn btn-ghost btn-danger btn-sm" onClick={() => act(document, "delete")}>
                      Eliminar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form onSubmit={search} className="mt-8">
          <h2 className="text-xl">Buscar texto en los documentos</h2>
          <p className="muted text-sm">Búsqueda híbrida (por significado y por palabras exactas). No usa el modelo de chat: devuelve fragmentos, no respuestas.</p>
          <div className="mt-2 flex gap-2">
            <label className="flex-1">
              <span className="sr-only">Texto a buscar</span>
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Por ejemplo: interés punitorio" className="field mt-0" />
            </label>
            <button className="btn btn-secondary" type="submit">
              Buscar
            </button>
          </div>
        </form>
        {hits ? (
          <ul className="mt-3 space-y-2" aria-label="Resultados">
            {hits.length === 0 ? <li className="muted text-sm">Sin resultados.</li> : null}
            {hits.map((hit) => (
              <li key={hit.chunkId} className="panel p-3 text-sm">
                <p className="muted text-xs">
                  {hit.filename} · página {hit.page}
                </p>
                <p className="mt-1">{hit.text}</p>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </main>
  );
}
