import { figuresIn, locateQuote, normalizeForMatch } from './quote';
import { assessSupport } from './support';

export interface EvidenceItem {
  /** Texto que ve el modelo (sin instrucciones sospechosas). */
  documentId: string;
  filename: string;
  page: number;
  pageLabel: string | null;
  chunkId: string;
  heading: string | null;
  /** Primera línea del documento: da contexto a un fragmento aislado. */
  docTitle?: string | null;
  /** Título y partes del documento tal como se indexaron con el fragmento. */
  context?: string | null;
  text: string;
}

export interface ModelEvidence {
  block: number;
  quote: string;
}

export interface ParsedAnswer {
  answer: string;
  evidence: ModelEvidence[];
  abstained: boolean;
}

/** Cita textual ya comprobada contra el fragmento recuperado. */
export interface VerifiedCitation extends EvidenceItem {
  quote: string;
}

/**
 * - verified: las citas respaldan todo lo que afirma la respuesta (según las
 *   comprobaciones léxicas; no prueba que sea correcta).
 * - inferred: las citas existen, pero parte de la respuesta no está en ellas.
 * - partial: hay avisos (citas descartadas, cifras, excepciones...).
 * - unverified: sin cita verificable.
 */
export type Verification = 'verified' | 'inferred' | 'partial' | 'unverified';

export interface GroundedAnswer {
  answer: string;
  citations: VerifiedCitation[];
  abstained: boolean;
  verification: Verification;
  /** Avisos para mostrar al usuario junto a la respuesta. */
  warnings: string[];
}

export const NO_VERIFIED_QUOTE =
  'No encontré respaldo textual verificable en los documentos para responder esa pregunta.';

export function asksForOverview(question: string) {
  const normalized = question
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
  return /de que trata|resumen|de que se trata|que es este|sobre que es/.test(
    normalized,
  );
}

const ABSENCE_AT_START =
  /^(el documento no (lo )?(indica|menciona|dice|especifica|contiene)|no (se )?(encuentra|encontre|menciona|indica|figura|especifica|hay (informacion|mencion))|no hay (evidencia|informacion))/;
const ABSENCE_ANYWHERE =
  /\b(no se (menciona|indica|especifica|establece|encuentra|dice|nombra|designa)|no figura|no hay (informacion|mencion|evidencia)|el documento no (lo )?(indica|menciona|dice|especifica|contiene))\b/;

/**
 * El modelo a veces responde "no lo indica" sin marcar abstained: se trata igual.
 * También cuando lo dice después de enumerar lo que sí hay ("X e Y son las partes, pero
 * no se menciona quién es el garante"): si no trae ninguna cifra, afirma que no hay respuesta.
 * Una respuesta con cifras y una aclaración ("... No se menciona la actualización") no se
 * descarta: tiene contenido propio.
 */
export function isAbstentionText(answer: string) {
  const text = answer
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .trim();
  if (ABSENCE_AT_START.test(text)) return true;
  return ABSENCE_ANYWHERE.test(text) && !/\d/.test(text);
}

export function parseModelAnswer(raw: string): ParsedAnswer | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(raw.slice(start, end + 1)) as {
      answer?: unknown;
      evidence?: unknown;
      abstained?: unknown;
    };
    const evidence = Array.isArray(value.evidence)
      ? value.evidence.flatMap((item: unknown) => {
          const entry = item as { block?: unknown; quote?: unknown };
          return Number.isInteger(entry?.block) &&
            typeof entry?.quote === 'string'
            ? [{ block: entry.block as number, quote: entry.quote }]
            : [];
        })
      : [];
    return {
      answer: typeof value.answer === 'string' ? value.answer.trim() : '',
      evidence,
      abstained: value.abstained === true,
    };
  } catch {
    return null;
  }
}

function abstention(answer: string, warnings: string[] = []): GroundedAnswer {
  return {
    answer,
    citations: [],
    abstained: true,
    verification: 'unverified',
    warnings,
  };
}

/**
 * Acepta una respuesta solo si al menos una cita textual del modelo aparece
 * en el fragmento que indica. El número de bloque, el documento y la página
 * salen siempre del fragmento recuperado, nunca del modelo.
 */
export function groundAnswer(
  raw: string,
  evidence: EvidenceItem[],
  question = '',
): GroundedAnswer {
  const parsed = parseModelAnswer(raw);
  if (!parsed) return abstention('No se pudo leer la respuesta del modelo.');
  if (parsed.abstained || isAbstentionText(parsed.answer)) {
    return abstention(parsed.answer || 'El documento no lo indica.');
  }

  const citations: VerifiedCitation[] = [];
  const seen = new Set<string>();
  let rejected = 0;
  for (const item of parsed.evidence) {
    const source = evidence[item.block - 1];
    if (!source || !locateQuote(source.text, item.quote)) {
      rejected += 1;
      continue;
    }
    const key = `${source.chunkId}:${normalizeForMatch(item.quote)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    citations.push({ ...source, quote: item.quote.trim() });
  }
  if (citations.length === 0) return abstention(NO_VERIFIED_QUOTE);

  const warnings: string[] = [];
  if (rejected > 0) {
    warnings.push(
      `${rejected} cita${rejected === 1 ? '' : 's'} del modelo no coincid${rejected === 1 ? 'e' : 'en'} con el texto de los documentos y se descartó.`,
    );
  }
  const supported = new Set(
    citations.flatMap((citation) => figuresIn(citation.quote)),
  );
  const unsupported = figuresIn(parsed.answer).filter(
    (figure) => !supported.has(figure),
  );
  if (unsupported.length > 0) {
    warnings.push(
      `La respuesta menciona cifras que no figuran en las citas: ${unsupported.join(', ')}. Verificalas en el documento.`,
    );
  }
  const support = assessSupport({
    question,
    answer: parsed.answer,
    citations,
    retrieved: evidence,
  });
  warnings.push(...support.warnings);
  if (support.unsupported.length > 0) {
    warnings.push(
      `Parte de la respuesta no está en las citas y es una deducción del modelo: «${support.unsupported
        .map((sentence) => sentence.slice(0, 100))
        .join('», «')}».`,
    );
  }
  return {
    answer: parsed.answer,
    citations,
    abstained: false,
    verification:
      support.unsupported.length > 0
        ? 'inferred'
        : warnings.length
          ? 'partial'
          : 'verified',
    warnings,
  };
}

const ESCAPES: Record<string, string> = {
  n: '\n',
  t: '\t',
  r: '',
  b: '',
  f: '',
  '"': '"',
  '\\': '\\',
  '/': '/',
};

/**
 * Texto de `"answer"` en un JSON que todavía se está recibiendo. Sirve para
 * mostrar la respuesta mientras llega; no está verificada hasta el final.
 */
export function extractAnswerText(raw: string): string {
  const key = /"answer"\s*:\s*"/.exec(raw);
  if (!key) return '';
  let index = key.index + key[0].length;
  let out = '';
  while (index < raw.length) {
    const char = raw[index];
    if (char === '\\') {
      const next = raw[index + 1];
      if (next === undefined) break;
      if (next === 'u') {
        const hex = raw.slice(index + 2, index + 6);
        if (hex.length < 4) break;
        out += String.fromCharCode(parseInt(hex, 16));
        index += 6;
        continue;
      }
      out += ESCAPES[next] ?? next;
      index += 2;
      continue;
    }
    if (char === '"') break;
    out += char;
    index += 1;
  }
  return out;
}
