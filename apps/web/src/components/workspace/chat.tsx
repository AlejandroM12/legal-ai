"use client";

import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Message } from "@/components/workspace/message";
import { Citation, DocumentRecord, MessageRecord } from "@/lib/types";

interface ChatProps {
  messages: MessageRecord[];
  busy: boolean;
  readyDocuments: DocumentRecord[];
  selected: string[];
  activeChunk: string | null;
  hasDocuments: boolean;
  onSelect: (ids: string[]) => void;
  onSend: (question: string) => void;
  onStop: () => void;
  onRegenerate: () => void;
  onOpenCitation: (citation: Citation) => void;
}

const SUGGESTIONS = [
  "¿Quiénes son las partes y qué rol tiene cada una?",
  "¿Cuál es el plazo y cuándo vence?",
  "¿Qué montos y formas de pago se establecen?",
  "¿Qué dice sobre la rescisión o terminación anticipada?",
];

export function Chat({
  messages,
  busy,
  readyDocuments,
  selected,
  activeChunk,
  hasDocuments,
  onSelect,
  onSend,
  onStop,
  onRegenerate,
  onOpenCitation,
}: ChatProps) {
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const last = messages.at(-1);
  const stage = last?.pending ? (last.stage === "generating" ? "Redactando la respuesta" : "Buscando en los documentos") : "";

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, last?.content]);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function submit() {
    const question = draft.trim();
    if (!question || busy || readyDocuments.length === 0) return;
    setDraft("");
    onSend(question);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    } else if (event.key === "Escape" && busy) {
      onStop();
    }
  }

  const suggestions =
    selected.length > 1 || (selected.length === 0 && readyDocuments.length > 1)
      ? ["¿Qué diferencias hay entre los documentos?", ...SUGGESTIONS.slice(0, 3)]
      : SUGGESTIONS;
  const scopeLabel =
    selected.length === 0
      ? `Todos los documentos listos (${readyDocuments.length})`
      : selected.length === 1
        ? (readyDocuments.find((document) => document.id === selected[0])?.filename ?? "1 documento")
        : `${selected.length} documentos`;

  return (
    <>
      <div className="scroll flex-1">
        <div className="thread">
          {messages.length === 0 ? (
            <div className="py-10">
              <h2 className="text-2xl">
                {readyDocuments.length > 0 ? "¿Qué querés saber de tus documentos?" : hasDocuments ? "Esperando a que termine la indexación" : "Empezá subiendo un PDF"}
              </h2>
              <p className="muted mt-2 max-w-xl">
                {readyDocuments.length > 0
                  ? "Cada respuesta trae la cita textual y la página. Si el documento no lo dice, la respuesta lo reconoce."
                  : hasDocuments
                    ? "Cuando un documento figure como Listo vas a poder preguntarle."
                    : "Arrastrá un PDF a la barra lateral. Queda en esta computadora y se indexa con el modelo local."}
              </p>
              {readyDocuments.length > 0 ? (
                <div className="mt-5 flex flex-wrap gap-2" aria-label="Preguntas sugeridas">
                  {suggestions.map((suggestion) => (
                    <button key={suggestion} type="button" className="chip" disabled={busy} onClick={() => onSend(suggestion)}>
                      {suggestion}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            messages.map((message, index) => (
              <Message
                key={message.id}
                message={message}
                isLast={index === messages.length - 1}
                busy={busy}
                activeChunk={activeChunk}
                onOpenCitation={onOpenCitation}
                onRegenerate={onRegenerate}
              />
            ))
          )}
          <div ref={endRef} />
        </div>
        <p role="status" className="sr-only-live">
          {stage}
        </p>
      </div>

      <div className="composer">
        <div className="composer-box">
          <details className="mb-2 text-sm">
            <summary className="muted">
              Consultando: <strong className="text-[var(--ink)]">{scopeLabel}</strong>
            </summary>
            <fieldset className="mt-2 max-h-40 space-y-1 overflow-y-auto">
              <legend className="sr-only">Documentos a consultar</legend>
              {readyDocuments.map((document) => (
                <label key={document.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={selected.includes(document.id)}
                    onChange={(event) =>
                      onSelect(event.target.checked ? [...selected, document.id] : selected.filter((id) => id !== document.id))
                    }
                  />
                  <span className="truncate-1">{document.filename}</span>
                </label>
              ))}
              {selected.length > 0 ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => onSelect([])}>
                  Consultar todos
                </button>
              ) : null}
            </fieldset>
          </details>
          <div className="flex items-end gap-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Pregunta</span>
              <textarea
                ref={inputRef}
                value={draft}
                rows={2}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={onKeyDown}
                disabled={readyDocuments.length === 0}
                placeholder={
                  readyDocuments.length === 0 ? "Subí un documento para preguntar" : "Preguntá algo sobre los documentos (Enter envía, Shift+Enter salto de línea)"
                }
                className="field mt-0 resize-none"
              />
            </label>
            {busy ? (
              <button type="button" className="btn btn-secondary" onClick={onStop}>
                <Icon name="stop" size={14} /> Detener
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={submit} disabled={!draft.trim() || readyDocuments.length === 0}>
                <Icon name="send" size={14} /> Enviar
              </button>
            )}
          </div>
          <p className="muted mt-2 text-xs">
            Herramienta de análisis documental. No reemplaza el consejo de un abogado. Ctrl+K enfoca la pregunta, Esc detiene la respuesta.
          </p>
        </div>
      </div>
    </>
  );
}
