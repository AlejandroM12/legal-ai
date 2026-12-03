import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { RetrievalModule } from '../retrieval/retrieval.module';
import { IngestionService } from './ingestion.service';
import { parsePdf } from './parser';
import { PDF_PARSER } from './pdf-parser';

@Module({
  imports: [AiModule, RetrievalModule],
  providers: [IngestionService, { provide: PDF_PARSER, useValue: parsePdf }],
  exports: [IngestionService],
})
export class IngestionModule {}
