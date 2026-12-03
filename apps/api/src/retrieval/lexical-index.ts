import { VectorFilter, VectorHit } from './vector-store';

export const LEXICAL_INDEX = Symbol('LEXICAL_INDEX');

/** Búsqueda por palabras exactas: artículos, nombres, montos, fechas. */
export interface LexicalIndex {
  search(
    query: string,
    filter: VectorFilter,
    limit: number,
  ): Promise<VectorHit[]>;
}
