/**
 * Que una frase exista en el documento no prueba que respalde la respuesta.
 * Estas comprobaciones son deterministas y baratas (corren en milisegundos, sin
 * llamar al modelo) y buscan los fallos que la verificación literal no ve:
 *
 * - oraciones de la respuesta que las citas no cubren (inferencia);
 * - nombres y meses que la respuesta afirma y las citas no contienen;
 * - condiciones, excepciones y negaciones de la frase citada que la respuesta omite;
 * - cláusulas o artículos mencionados que no existen en lo recuperado;
 * - cifras distintas entre documentos citados (posible modificación o contradicción).
 *
 * Son heurísticas léxicas: no entienden el sentido. Un aviso significa "mirá
 * esto", no "está mal"; y su ausencia no prueba que la respuesta sea correcta.
 */
import { figuresIn, locateQuote, normalizeForMatch } from './quote';

const STOPWORDS = new Set(
  (
    'para como pero esta este esto estos estas esos esas ese esa sobre entre desde hasta ' +
    'cuando donde porque segun seg cada otro otra otros otras tiene tienen tener sera seran ' +
    'debe deben puede pueden hace hacen ser son fue fueron esta estan estar sido sin con por ' +
    'del las los una uno unos unas que quien cual cuales les sus mas muy tambien asi aqui ' +
    'documento documentos texto indica indican menciona establece establecen dice dicen'
  ).split(' '),
);

const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'setiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

const CONDITION_WORDS =
  /\b(salvo|excepto|a menos que|siempre que|siempre y cuando|sin perjuicio|con excepcion|no obstante|solo si|unicamente si|en caso de que|a condicion)\b/;
const NEGATION_TOKENS = new Set([
  'no',
  'nunca',
  'sin',
  'ni',
  'tampoco',
  'salvo',
  'excepto',
]);

const plain = (text: string) =>
  text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

function words(text: string) {
  return plain(text).match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Raíz aproximada: tolera plurales y flexión sin un lematizador. */
function stem(word: string) {
  return word.length > 6 ? word.slice(0, 6) : word.replace(/(es|s)$/, '');
}

function contentStems(text: string) {
  return words(text)
    .filter((word) => word.length >= 4 && !STOPWORDS.has(word))
    .map(stem);
}

function sentencesOf(text: string) {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

export interface SupportInput {
  question: string;
  answer: string;
  citations: {
    quote: string;
    text: string;
    documentId: string;
    filename?: string;
    /** Título y partes del documento tal como se indexaron con el fragmento. */
    context?: string | null;
  }[];
  /** Todo lo recuperado, no solo lo citado. */
  retrieved: { text: string }[];
}

export interface SupportReport {
  /** Oraciones de la respuesta que las citas no cubren. */
  unsupported: string[];
  /** Proporción 0..1 del contenido de la respuesta que aparece en las citas. */
  coverage: number;
  warnings: string[];
}

/** Por debajo de esta proporción una oración se considera no cubierta por las citas. */
export const SENTENCE_SUPPORT_MIN = 0.5;

export function assessSupport(input: SupportInput): SupportReport {
  const warnings: string[] = [];
  const quoteText = input.citations.map((citation) => citation.quote).join(' ');
  const quoteStems = new Set(contentStems(quoteText));
  // Repetir palabras de la pregunta no es afirmar algo nuevo.
  const questionStems = new Set(contentStems(input.question));

  const unsupported: string[] = [];
  let total = 0;
  let covered = 0;
  for (const sentence of sentencesOf(input.answer)) {
    const stems = [...new Set(contentStems(sentence))].filter(
      (item) => !questionStems.has(item),
    );
    if (stems.length === 0) continue;
    const hits = stems.filter((item) => quoteStems.has(item)).length;
    total += stems.length;
    covered += hits;
    if (hits / stems.length < SENTENCE_SUPPORT_MIN) unsupported.push(sentence);
  }
  const coverage = total === 0 ? 1 : covered / total;

  // Nombres propios y meses que la respuesta afirma y la cita no contiene.
  const allowed = new Set([...words(quoteText), ...words(input.question)]);
  // Nombres compuestos (Juan Pérez) en cualquier lugar, y palabras capitalizadas
  // sueltas solo si no abren una oración.
  const candidates = [
    ...(
      input.answer.match(/\p{Lu}\p{L}{2,}(?:\s+\p{Lu}\p{L}{2,})+/gu) ?? []
    ).flatMap((name) => name.split(/\s+/)),
    ...(input.answer.match(/(?<![.!?]\s)(?<!^)\b\p{Lu}\p{L}{3,}/gu) ?? []),
  ].map(plain);
  const names = [...new Set(candidates)].filter(
    (name) =>
      !allowed.has(name) && !STOPWORDS.has(name) && !MONTHS.includes(name),
  );
  if (names.length > 0) {
    warnings.push(
      `La respuesta nombra a ${names
        .slice(0, 4)
        .join(', ')} y eso no figura en las citas. Verificalo en el documento.`,
    );
  }
  const answerWords = new Set(words(input.answer));
  const quoteWords = new Set(words(quoteText));
  const months = MONTHS.filter(
    (month) => answerWords.has(month) && !quoteWords.has(month),
  );
  if (months.length > 0) {
    warnings.push(
      `La respuesta menciona ${months.join(', ')} y ese mes no figura en las citas.`,
    );
  }

  // Condiciones y excepciones de la frase citada que la cita no incluye.
  const condition = input.citations.find((citation) => {
    const found = locateQuote(citation.text, citation.quote);
    if (!found) return false;
    const around = containingSentences(citation.text, found.start, found.end);
    return (
      CONDITION_WORDS.test(plain(around)) &&
      !CONDITION_WORDS.test(plain(citation.quote))
    );
  });
  if (condition) {
    warnings.push(
      'La oración citada continúa con una condición o excepción (por ejemplo «salvo», «siempre que»). Leé la oración completa antes de concluir.',
    );
  }

  // Negación en la frase citada que la respuesta no refleja.
  const answerNegated = [...answerWords].some((word) =>
    NEGATION_TOKENS.has(word),
  );
  const negated = input.citations.find((citation) =>
    words(citation.quote).some((word) => NEGATION_TOKENS.has(word)),
  );
  if (negated && !answerNegated) {
    warnings.push(
      'La cita contiene una negación o una excepción que la respuesta no refleja. Puede estar invirtiendo el sentido.',
    );
  }

  // La pregunta nombra a una parte (por ejemplo "el locatario Romina Ejemplo Muestra") y las citas
  // salen de un documento que no la menciona: la respuesta puede ser de otro contrato parecido.
  const sources = normalizeForMatch(
    input.citations
      .map((c) => `${c.quote} ${c.text} ${c.context ?? ''} ${c.filename ?? ''}`)
      .join(' '),
  );
  const askedNames = [
    ...new Set(
      input.question.match(/\p{Lu}\p{L}{2,}(?:\s+\p{Lu}\p{L}{2,})+/gu) ?? [],
    ),
  ].filter((name) => !sources.includes(normalizeForMatch(name)));
  if (askedNames.length > 0 && input.citations.length > 0) {
    warnings.push(
      `La pregunta nombra a «${askedNames[0]}», pero las citas salen de documentos que no lo mencionan. Puede estar respondiendo sobre otro documento: verificá a cuál corresponde.`,
    );
  }

  // Cláusulas o artículos que la respuesta menciona y que nadie recuperó.
  const retrievedNorm = input.retrieved
    .map((item) => normalizeForMatch(item.text))
    .join('|');
  const refs = [
    ...input.answer.matchAll(
      /\b(cl[aá]usula|art[ií]culo|art\.)\s+([\p{L}]+|\d+[\d.]*)/giu,
    ),
  ];
  const missing = [
    ...new Set(
      refs
        .filter((match) => {
          const keyword = plain(match[1]).startsWith('cl')
            ? 'clausula'
            : 'articulo';
          return !retrievedNorm.includes(keyword + normalizeForMatch(match[2]));
        })
        .map((match) => `${match[1]} ${match[2]}`),
    ),
  ];
  if (missing.length > 0) {
    warnings.push(
      `La respuesta menciona «${missing.slice(0, 3).join('», «')}», que no aparece en los fragmentos recuperados.`,
    );
  }

  // Cifras distintas entre documentos citados.
  const perDocument = new Map<string, Set<string>>();
  for (const citation of input.citations) {
    const set = perDocument.get(citation.documentId) ?? new Set<string>();
    figuresIn(citation.quote).forEach((figure) => set.add(figure));
    perDocument.set(citation.documentId, set);
  }
  const sets = [...perDocument.values()].filter((set) => set.size > 0);
  if (sets.length >= 2) {
    const shared = sets[0];
    const disjoint = sets
      .slice(1)
      .every((set) => [...set].every((figure) => !shared.has(figure)));
    if (disjoint) {
      warnings.push(
        'Los documentos citados traen cifras distintas. Puede haber una modificación o una contradicción: revisá cuál rige.',
      );
    }
  }

  return { unsupported, coverage, warnings };
}

/** Oraciones del fragmento que contienen la cita, más la siguiente si empieza con una condición. */
function containingSentences(text: string, start: number, end: number) {
  let from = start;
  while (from > 0 && !/[.!?\n]/.test(text[from - 1])) from -= 1;
  let to = end;
  while (to < text.length && !/[.!?\n]/.test(text[to])) to += 1;
  let around = text.slice(from, Math.min(text.length, to + 1));
  const following = text.slice(to + 1).trimStart();
  if (/^(salvo|excepto|no obstante|sin perjuicio)/i.test(plain(following))) {
    around += ` ${following.split(/(?<=[.!?])\s/)[0]}`;
  }
  return around;
}
