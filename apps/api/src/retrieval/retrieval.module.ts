import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiModule } from '../ai/ai.module';
import { LEXICAL_INDEX } from './lexical-index';
import { MemoryVectorStore } from './memory-vector.store';
import { PostgresLexicalIndex } from './postgres-lexical.index';
import { QdrantVectorStore } from './qdrant-vector.store';
import { RetrievalService } from './retrieval.service';
import { SearchController } from './search.controller';
import { VECTOR_STORE } from './vector.tokens';

@Module({
  imports: [AiModule],
  controllers: [SearchController],
  providers: [
    RetrievalService,
    MemoryVectorStore,
    QdrantVectorStore,
    PostgresLexicalIndex,
    { provide: LEXICAL_INDEX, useExisting: PostgresLexicalIndex },
    {
      provide: VECTOR_STORE,
      inject: [ConfigService, MemoryVectorStore, QdrantVectorStore],
      useFactory: (
        config: ConfigService,
        memory: MemoryVectorStore,
        qdrant: QdrantVectorStore,
      ) => (config.get('VECTOR_STORE') === 'memory' ? memory : qdrant),
    },
  ],
  exports: [RetrievalService, VECTOR_STORE],
})
export class RetrievalModule {}
