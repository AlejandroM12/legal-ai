import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EMBEDDING_PROVIDER } from '../ai/ai.tokens';
import { EmbeddingProvider } from '../ai/ai.types';
import { fuseRanked } from './fusion';
import { LEXICAL_INDEX, LexicalIndex } from './lexical-index';
import { VECTOR_STORE } from './vector.tokens';
import { VectorFilter, VectorHit, VectorStore } from './vector-store';

export interface SearchResult {
  hits: VectorHit[];
  embeddingMs: number;
  retrievalMs: number;
}

@Injectable()
export class RetrievalService {
  private readonly logger = new Logger(RetrievalService.name);

  constructor(
    @Inject(EMBEDDING_PROVIDER) private readonly embeddings: EmbeddingProvider,
    @Inject(VECTOR_STORE) private readonly vectors: VectorStore,
    private readonly config: ConfigService,
    @Optional() @Inject(LEXICAL_INDEX) private readonly lexical?: LexicalIndex,
  ) {}

  /**
   * Búsqueda híbrida: semántica (Qdrant) y textual (PostgreSQL) en paralelo,
   * fusionadas por rango. La textual rescata términos exactos que un embedding
   * multilingüe pequeño diluye (números de artículo, montos, nombres propios).
   */
  async search(
    query: string,
    filter: VectorFilter,
    signal?: AbortSignal,
    limitOverride?: number,
  ): Promise<SearchResult> {
    const limit = limitOverride ?? Number(this.config.get('TOP_K') ?? 6);
    const candidates = limit * 3;
    const threshold = Number(this.config.get('SIMILARITY_THRESHOLD') ?? 0.25);

    const embedStarted = Date.now();
    const [vector] = await this.embeddings.embed([query], {
      signal,
      kind: 'query',
    });
    const embeddingMs = Date.now() - embedStarted;

    const searchStarted = Date.now();
    const [semantic, textual] = await Promise.all([
      this.vectors.search(vector, filter, candidates, threshold),
      this.lexical
        ? this.lexical
            .search(query, filter, candidates)
            .catch((error: Error) => {
              this.logger.warn(`Búsqueda textual falló: ${error.message}`);
              return [] as VectorHit[];
            })
        : Promise.resolve([] as VectorHit[]),
    ]);
    const hits = fuseRanked(
      [
        { source: 'semantic', hits: semantic },
        { source: 'lexical', hits: textual },
      ],
      limit,
    );
    return { hits, embeddingMs, retrievalMs: Date.now() - searchStarted };
  }
}
