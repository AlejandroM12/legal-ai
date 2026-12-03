import { EvidenceItem, VerifiedCitation } from '../rag/grounding';
import { locateQuote, normalizeForMatch } from '../rag/quote';

export interface RawItem {
  label: string;
  detail: string;
  evidence: Array<{ block: number; quote: string }>;
}

export interface VerifiedItem {
  label: string;
  detail: string;
  citations: VerifiedCitation[];
}

export function parseItems(raw: string): RawItem[] | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(raw.slice(start, end + 1)) as { items?: unknown };
    if (!Array.isArray(value.items)) return null;
    return value.items.flatMap((entry: unknown) => {
      const item = entry as {
        label?: unknown;
        detail?: unknown;
        evidence?: unknown;
      };
      if (typeof item?.label !== 'string' || typeof item.detail !== 'string') {
        return [];
      }
      const evidence = Array.isArray(item.evidence)
        ? item.evidence.flatMap((piece: unknown) => {
            const cite = piece as { block?: unknown; quote?: unknown };
            return Number.isInteger(cite?.block) &&
              typeof cite?.quote === 'string'
              ? [{ block: cite.block as number, quote: cite.quote }]
              : [];
          })
        : [];
      return [
        { label: item.label.trim(), detail: item.detail.trim(), evidence },
      ];
    });
  } catch {
    return null;
  }
}

/**
 * Conserva solo los puntos con al menos una cita textual comprobada contra el
 * bloque que el modelo indicó. Un punto sin respaldo no se muestra.
 */
export function verifyItems(items: RawItem[], evidence: EvidenceItem[]) {
  const verified: VerifiedItem[] = [];
  let dropped = 0;
  for (const item of items) {
    const citations: VerifiedCitation[] = [];
    const seen = new Set<string>();
    for (const piece of item.evidence) {
      const source = evidence[piece.block - 1];
      if (!source || !locateQuote(source.text, piece.quote)) continue;
      const key = `${source.chunkId}:${normalizeForMatch(piece.quote)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      citations.push({ ...source, quote: piece.quote.trim() });
    }
    if (citations.length === 0 || !item.label || !item.detail) {
      dropped += 1;
      continue;
    }
    verified.push({ label: item.label, detail: item.detail, citations });
  }
  return { items: verified, dropped };
}
