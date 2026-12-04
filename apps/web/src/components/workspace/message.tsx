import { useState } from "react";
import { Icon } from "@/components/icons";
import { SourceCard } from "@/components/workspace/source-card";
import { Citation, MessageRecord } from "@/lib/types";

interface MessageProps {
  message: MessageRecord;
  isLast: boolean;
  busy: boolean;
  activeChunk: string | null;
  onOpenCitation: (citation: Citation) => void;
  onRegenerate: () => void;
}

const stageText = {
  retrieving: "Buscando en los documentos",
  generating: "Redactando la respuesta",
} as const;

export function Message({ message, isLast, busy, activeChunk, onOpenCitation, onRegenerate }: MessageProps) {
  const [copied, setCopied] = useState(false);

  if (message.role === "user") {
    return (
      <div className="msg">
        <p className="msg-user">{message.content}</p>
      </div>
    );
  }

  async function copy() {
    const sources = message.citations
      .map((citation, index) => `[${index + 1}] ${citation.filename}, pág. ${citation.page}: «${citation.quote}»`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(sources ? `${message.content}\n\nFuentes:\n${sources}` : message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // el navegador bloqueó el portapapeles
    }
  }

  if (message.pending) {
    return (
      <div className="msg msg-assistant">
        <p className="label-line">
          <span className="dots">{message.stage ? stageText[message.stage] : "Preparando"}</span>
          {message.content ? <span className="badge badge-warn">Borrador: se verifica al terminar</span> : null}
        </p>
        {message.content ? <p className="answer muted">{message.content}</p> : null}
      </div>
    );
  }

  if (message.failed) {
    return (
      <div className="msg msg-assistant">
        {message.cancelled ? (
          <p className="notice" role="status">
            {message.failed}
          </p>
        ) : (
          <p className="notice notice-danger" role="alert">
            {message.failed}
          </p>
        )}
        {isLast && !busy ? (
          <button type="button" className="btn btn-secondary btn-sm mt-2" onClick={onRegenerate}>
            <Icon name="refresh" size={13} /> Reintentar
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="msg msg-assistant">
      <p className="label-line">
        <span>Respuesta del modelo</span>
        {message.abstained ? (
          <span className="badge badge-warn">Sin respaldo en los documentos</span>
        ) : message.verification === "verified" ? (
          <span className="badge badge-ok">Cita textual verificada</span>
        ) : message.verification === "inferred" ? (
          <span className="badge badge-warn">Incluye una deducción</span>
        ) : message.verification === "partial" ? (
          <span className="badge badge-warn">Verificación parcial</span>
        ) : null}
      </p>
      <p className="answer">{message.content}</p>
      {message.warnings.map((warning) => (
        <p key={warning} className="notice mt-2" role="note">
          {warning}
        </p>
      ))}
      {message.citations.length > 0 ? (
        <>
          <p className="eyebrow mt-4">Citas textuales del documento</p>
          <ul className="sources" aria-label="Fuentes consultadas">
            {message.citations.map((citation, index) => (
              <SourceCard
                key={`${citation.chunkId}-${index}`}
                citation={citation}
                index={index}
                active={activeChunk === citation.chunkId}
                onOpen={onOpenCitation}
              />
            ))}
          </ul>
        </>
      ) : null}
      <div className="mt-2 flex gap-1">
        <button type="button" className="icon-btn" onClick={copy} aria-label="Copiar respuesta" title="Copiar respuesta">
          <Icon name="copy" />
        </button>
        {isLast && !busy ? (
          <button type="button" className="icon-btn" onClick={onRegenerate} aria-label="Regenerar respuesta" title="Regenerar respuesta">
            <Icon name="refresh" />
          </button>
        ) : null}
        {copied ? <span className="muted self-center text-xs">Copiado</span> : null}
      </div>
    </div>
  );
}
