import { Icon } from "@/components/icons";
import { Citation } from "@/lib/types";

export function pageLabel(citation: Pick<Citation, "page" | "pageLabel">) {
  return citation.pageLabel && citation.pageLabel !== String(citation.page)
    ? `pág. ${citation.page} (impresa ${citation.pageLabel})`
    : `pág. ${citation.page}`;
}

interface SourceCardProps {
  citation: Citation;
  index?: number;
  active?: boolean;
  onOpen: (citation: Citation) => void;
}

/**
 * Una cita textual. La cita (entre comillas) es texto del documento; lo que
 * está arriba, en la respuesta, es interpretación del modelo.
 */
export function SourceCard({ citation, index, active, onOpen }: SourceCardProps) {
  return (
    <li className="source" aria-current={active ? "true" : undefined}>
      <p className="muted flex flex-wrap items-center gap-x-2 text-xs">
        {index !== undefined ? <strong className="text-[var(--ink)]">[{index + 1}]</strong> : null}
        <span className="truncate-1 max-w-full">{citation.filename}</span>
        <span>· {pageLabel(citation)}</span>
        {citation.heading ? <span className="truncate-1 max-w-full">· {citation.heading}</span> : null}
      </p>
      <blockquote>«{citation.quote}»</blockquote>
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpen(citation)}>
        <Icon name="external" size={13} /> Ver en el documento
      </button>
    </li>
  );
}
