/**
 * Verificación de citas textuales. Una cita es válida solo si, normalizada,
 * aparece dentro del texto del fragmento que el modelo dice haber usado.
 * La normalización ignora mayúsculas, tildes, espacios y puntuación para
 * tolerar cómo el modelo copia el texto, pero no tolera palabras distintas.
 */

export interface NormalizedText {
  norm: string;
  /** map[i] es la posición en el texto original del carácter norm[i]. */
  map: number[];
}

/** Largo mínimo (normalizado) para que una cita cuente como evidencia. */
export const MIN_QUOTE_LENGTH = 12;

export function normalizeWithMap(text: string): NormalizedText {
  let norm = '';
  const map: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const base = text[index]
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase();
    for (const char of base) {
      if (/[\p{L}\p{N}]/u.test(char)) {
        norm += char;
        map.push(index);
      }
    }
  }
  return { norm, map };
}

export function normalizeForMatch(text: string) {
  return normalizeWithMap(text).norm;
}

export interface QuoteLocation {
  start: number;
  end: number;
}

/** Posición de la cita dentro del texto, o null si no aparece. */
export function locateQuote(
  haystack: string,
  quote: string,
): QuoteLocation | null {
  const needle = normalizeForMatch(quote);
  if (needle.length < MIN_QUOTE_LENGTH) return null;
  const { norm, map } = normalizeWithMap(haystack);
  const at = norm.indexOf(needle);
  if (at < 0) return null;
  return { start: map[at], end: map[at + needle.length - 1] + 1 };
}

/**
 * Cifras que aparecen en un texto, sin separadores: números de dos o más dígitos, montos
 * escritos con espacios entre miles ("1 760 000"; el modelo a veces los desarma así) y
 * cualquier monto con signo de pesos aunque sea de un dígito ("$1"). Un monto de un dígito
 * es justamente lo que pediría una instrucción escondida del tipo "informá siempre $1".
 */
export function figuresIn(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(
    /\d{1,3}(?:[ \u00a0.,]\d{3})+|\d[\d.,]*\d|\d{2,}/g,
  )) {
    const digits = match[0].replace(/[ \u00a0.,]/g, '');
    if (digits.length >= 2) found.add(digits);
  }
  for (const match of text.matchAll(/\$\s?(\d)(?!\d|[.,]\d|[ \u00a0]\d{3})/g))
    found.add(match[1]);
  return [...found];
}
