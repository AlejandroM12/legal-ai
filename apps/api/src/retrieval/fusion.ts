import { VectorHit } from './vector-store';

/**
 * Reciprocal Rank Fusion: combina rankings de búsquedas distintas sin mezclar
 * sus puntajes (el coseno y el ranking textual no están en la misma escala).
 * Un fragmento que aparece alto en varias listas sube.
 */
export function fuseRanked(
  lists: Array<{ source: 'semantic' | 'lexical'; hits: VectorHit[] }>,
  limit: number,
  k = 60,
): VectorHit[] {
  const merged = new Map<string, VectorHit & { rrf: number }>();
  for (const { source, hits } of lists) {
    hits.forEach((hit, rank) => {
      const entry = merged.get(hit.chunkId) ?? {
        ...hit,
        sources: [] as Array<'semantic' | 'lexical'>,
        rrf: 0,
      };
      entry.rrf += 1 / (k + rank + 1);
      entry.sources = [...new Set([...(entry.sources ?? []), source])];
      merged.set(hit.chunkId, entry);
    });
  }
  return [...merged.values()]
    .sort((a, b) => b.rrf - a.rrf)
    .slice(0, limit)
    .map(({ rrf, ...hit }) => ({ ...hit, score: rrf }));
}

/** Palabras útiles para una búsqueda textual: sin tildes, sin signos. */
export function lexicalTerms(query: string): string[] {
  const words =
    query
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .match(/[\p{L}\p{N}][\p{L}\p{N}.,]*[\p{L}\p{N}]|[\p{L}\p{N}]/gu) ?? [];
  return [
    ...new Set(words.filter((word) => word.length >= 3 || /\d/.test(word))),
  ];
}
