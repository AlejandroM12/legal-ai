import { fuseRanked, lexicalTerms } from './fusion';
import { VectorHit } from './vector-store';

const hit = (chunkId: string): VectorHit => ({
  chunkId,
  documentId: 'd',
  page: 1,
  text: chunkId,
  score: 0.5,
});

describe('fuseRanked', () => {
  it('raises a chunk that both searches found', () => {
    const fused = fuseRanked(
      [
        { source: 'semantic', hits: [hit('a'), hit('b'), hit('c')] },
        { source: 'lexical', hits: [hit('c'), hit('d')] },
      ],
      3,
    );
    expect(fused[0].chunkId).toBe('c');
    expect(fused[0].sources).toEqual(['semantic', 'lexical']);
    expect(fused).toHaveLength(3);
  });

  it('keeps an exact-term hit the embedding missed', () => {
    const fused = fuseRanked(
      [
        { source: 'semantic', hits: [] },
        { source: 'lexical', hits: [hit('articulo-45')] },
      ],
      5,
    );
    expect(fused.map((item) => item.chunkId)).toEqual(['articulo-45']);
  });
});

describe('lexicalTerms', () => {
  it('drops accents, signs and short words but keeps amounts and numbers', () => {
    expect(lexicalTerms('¿Cuál es el interés de $800.000 por mora?')).toEqual([
      'cual',
      'interes',
      '800.000',
      'por',
      'mora',
    ]);
    expect(lexicalTerms('art 5')).toEqual(['art', '5']);
  });
});
