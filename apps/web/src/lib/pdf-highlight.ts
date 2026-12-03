/**
 * Ubica un texto dentro de los fragmentos de texto de una página de PDF.
 * Normaliza igual que la API (sin tildes, mayúsculas, espacios ni puntuación)
 * para tolerar saltos de línea, guiones y cómo cada extractor parte el texto,
 * pero no tolera palabras distintas.
 */

export interface TextRange {
  /** Índice del fragmento de texto de la página. */
  item: number;
  /** Desplazamiento dentro del texto original del fragmento. */
  start: number;
  end: number;
}

export function normalizeChar(char: string) {
  return char
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

export function normalizeText(text: string) {
  let out = "";
  for (const char of text) out += normalizeChar(char);
  return out;
}

interface Flattened {
  norm: string;
  /** owner[i]: fragmento y posición original del carácter norm[i]. */
  owner: { item: number; offset: number }[];
}

export function flatten(items: string[]): Flattened {
  let norm = "";
  const owner: Flattened["owner"] = [];
  items.forEach((text, item) => {
    for (let offset = 0; offset < text.length; offset += 1) {
      const piece = normalizeChar(text[offset]);
      for (let k = 0; k < piece.length; k += 1) {
        norm += piece[k];
        owner.push({ item, offset });
      }
    }
  });
  return { norm, owner };
}

/** Rangos por fragmento que cubren la `occurrence`-ésima aparición del texto, o null. */
export function locateInItems(items: string[], needle: string, occurrence = 0): TextRange[] | null {
  const target = normalizeText(needle);
  if (target.length < 3) return null;
  const { norm, owner } = flatten(items);
  let at = -1;
  for (let found = 0; found <= occurrence; found += 1) {
    at = norm.indexOf(target, at + 1);
    if (at < 0) return null;
  }
  return rangesFor(owner, at, at + target.length - 1);
}

/** Cantidad de apariciones (sin solaparse) del texto en la página. */
export function countInItems(items: string[], needle: string): number {
  const target = normalizeText(needle);
  if (target.length < 2) return 0;
  const { norm } = flatten(items);
  let count = 0;
  for (let at = norm.indexOf(target); at >= 0; at = norm.indexOf(target, at + target.length)) count += 1;
  return count;
}

function rangesFor(owner: Flattened["owner"], first: number, last: number): TextRange[] {
  const ranges: TextRange[] = [];
  for (let index = first; index <= last; index += 1) {
    const { item, offset } = owner[index];
    const current = ranges[ranges.length - 1];
    if (current && current.item === item) current.end = offset + 1;
    else ranges.push({ item, start: offset, end: offset + 1 });
  }
  return ranges;
}
