"use client";

import { DragEvent, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { stageLabel, statusLabel } from "@/lib/status";
import { ConversationRecord, DocumentRecord, WorkspaceRecord } from "@/lib/types";

interface SidebarProps {
  workspaces: WorkspaceRecord[];
  scope: string;
  documents: DocumentRecord[];
  conversations: ConversationRecord[];
  activeConversation: string | null;
  activeDocument: string | null;
  uploadNote: string;
  onScope: (scope: string) => void;
  onCreateWorkspace: () => void;
  onUpload: (files: File[]) => void;
  onOpenDocument: (document: DocumentRecord) => void;
  onDocumentAction: (document: DocumentRecord, action: "rename" | "delete" | "retry" | "move") => void;
  onNewConversation: () => void;
  onOpenConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onClose: () => void;
}

export function Sidebar(props: SidebarProps) {
  const { workspaces, scope, documents, conversations, activeConversation, activeDocument } = props;
  const [over, setOver] = useState(false);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    const files = [...event.dataTransfer.files].filter((file) => file.name.toLowerCase().endsWith(".pdf"));
    if (files.length) props.onUpload(files);
  }

  const visible = documents.filter((document) => document.filename.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <nav className="sidebar" aria-label="Expedientes, documentos y conversaciones">
      <div className="only-mobile flex justify-end border-b border-[var(--line)] p-1">
        <button type="button" className="btn btn-ghost btn-sm" onClick={props.onClose}>
          <Icon name="x" size={14} /> Cerrar la barra lateral
        </button>
      </div>
      <div className="side-section">
        <div className="side-heading">
          <h2 className="eyebrow">Expedientes</h2>
          <button type="button" className="icon-btn" onClick={props.onCreateWorkspace} aria-label="Nuevo expediente" title="Nuevo expediente">
            <Icon name="plus" size={14} />
          </button>
        </div>
        <ul>
          {[{ id: "all", name: "Todos los documentos", documentCount: null }, { id: "none", name: "Sin expediente", documentCount: null }, ...workspaces].map((item) => (
            <li key={item.id}>
              <button type="button" className="row" aria-pressed={scope === item.id} onClick={() => props.onScope(item.id)}>
                <Icon name="folder" size={14} />
                <span className="grow truncate-1">{item.name}</span>
                {"documentCount" in item && item.documentCount !== null ? <span className="muted text-xs">{item.documentCount}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="side-section min-h-0 flex-1 overflow-y-auto border-t border-[var(--line)]">
        <div className="side-heading">
          <h2 className="eyebrow">Documentos</h2>
          <button type="button" className="icon-btn" onClick={() => input.current?.click()} aria-label="Subir PDF" title="Subir PDF">
            <Icon name="plus" size={14} />
          </button>
        </div>
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          aria-label="Elegir archivos PDF"
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = "";
            if (files.length) props.onUpload(files);
          }}
        />
        <div
          className="dropzone"
          data-over={over}
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          Arrastrá PDFs acá o <button type="button" className="underline" onClick={() => input.current?.click()}>elegilos</button>
        </div>
        <p role="status" className="muted mt-1 min-h-4 px-1 text-xs">
          {props.uploadNote}
        </p>
        {documents.length > 6 ? (
          <label className="mt-1 block">
            <span className="sr-only">Buscar documentos</span>
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por nombre" className="field mt-0 py-1.5 text-sm" />
          </label>
        ) : null}
        <ul className="mt-1">
          {visible.length === 0 ? <li className="muted px-2 py-2 text-sm">{documents.length === 0 ? "Todavía no hay documentos." : "Sin coincidencias."}</li> : null}
          {visible.map((document) => (
            <li key={document.id} className="group relative">
              <button
                type="button"
                className="row"
                aria-current={activeDocument === document.id}
                onClick={() => props.onOpenDocument(document)}
                title={document.errorMessage ?? document.filename}
              >
                <Icon name="file" size={14} />
                <span className="grow">
                  <span className="truncate-1 block">{document.filename}</span>
                  {document.status === "PROCESSED" ? (
                    <span className="muted block text-xs">
                      {document.pageCount ?? "?"} pág.{document.ocrPages > 0 ? ` · OCR ${document.ocrPages}` : ""}
                      {document.stale ? " · reindexar" : ""}
                    </span>
                  ) : document.status === "FAILED" ? (
                    <span className="block text-xs text-[var(--danger)]">{statusLabel.FAILED}</span>
                  ) : (
                    <span className="muted block text-xs">
                      {stageLabel[document.stage ?? "queued"] ?? statusLabel[document.status]} · {document.progress}%
                      <span className="progress mt-1 block">
                        <span style={{ width: `${Math.max(4, document.progress)}%` }} />
                      </span>
                    </span>
                  )}
                </span>
              </button>
              <details className="absolute top-1 right-1">
                <summary className="icon-btn list-none" aria-label={`Acciones de ${document.filename}`}>
                  ⋯
                </summary>
                <div className="panel absolute right-0 z-10 mt-1 grid w-44 p-1 text-sm">
                  <button type="button" className="row" onClick={() => props.onDocumentAction(document, "rename")}>
                    <Icon name="edit" size={13} /> Renombrar
                  </button>
                  <button type="button" className="row" onClick={() => props.onDocumentAction(document, "move")}>
                    <Icon name="folder" size={13} /> Mover a expediente
                  </button>
                  <button type="button" className="row" onClick={() => props.onDocumentAction(document, "retry")}>
                    <Icon name="refresh" size={13} /> {document.status === "FAILED" ? "Reintentar" : "Reindexar"}
                  </button>
                  <button type="button" className="row btn-danger" onClick={() => props.onDocumentAction(document, "delete")}>
                    <Icon name="trash" size={13} /> Eliminar
                  </button>
                </div>
              </details>
            </li>
          ))}
        </ul>
      </div>

      <div className="side-section max-h-[34%] overflow-y-auto border-t border-[var(--line)]">
        <div className="side-heading">
          <h2 className="eyebrow">Conversaciones</h2>
          <button type="button" className="icon-btn" onClick={props.onNewConversation} aria-label="Nueva conversación" title="Nueva conversación">
            <Icon name="plus" size={14} />
          </button>
        </div>
        <ul>
          {conversations.length === 0 ? <li className="muted px-2 py-1 text-sm">Sin conversaciones.</li> : null}
          {conversations.map((conversation) => (
            <li key={conversation.id} className="group flex items-center">
              <button type="button" className="row" aria-current={activeConversation === conversation.id} onClick={() => props.onOpenConversation(conversation.id)}>
                <Icon name="chat" size={14} />
                <span className="grow truncate-1">{conversation.title}</span>
              </button>
              <button type="button" className="icon-btn shrink-0" onClick={() => props.onDeleteConversation(conversation.id)} aria-label={`Eliminar la conversación ${conversation.title}`}>
                <Icon name="trash" size={13} />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
