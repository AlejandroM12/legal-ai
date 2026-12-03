import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { RetrievalModule } from '../retrieval/retrieval.module';
import { SystemController } from './system.controller';

@Module({
  imports: [AiModule, RetrievalModule],
  controllers: [SystemController],
})
export class SystemModule {}
