import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CHAT_PROVIDER, EMBEDDING_PROVIDER } from './ai.tokens';
import { MockAiProvider } from './mock-ai.provider';
import { OllamaProvider } from './ollama.provider';
import { OllamaStatusService } from './ollama-status.service';

@Module({
  providers: [
    MockAiProvider,
    OllamaProvider,
    OllamaStatusService,
    {
      provide: EMBEDDING_PROVIDER,
      inject: [ConfigService, MockAiProvider, OllamaProvider],
      useFactory: (
        config: ConfigService,
        mock: MockAiProvider,
        ollama: OllamaProvider,
      ) => (config.get('AI_PROVIDER') === 'mock' ? mock : ollama),
    },
    {
      provide: CHAT_PROVIDER,
      inject: [ConfigService, MockAiProvider, OllamaProvider],
      useFactory: (
        config: ConfigService,
        mock: MockAiProvider,
        ollama: OllamaProvider,
      ) => (config.get('AI_PROVIDER') === 'mock' ? mock : ollama),
    },
  ],
  exports: [
    EMBEDDING_PROVIDER,
    CHAT_PROVIDER,
    OllamaProvider,
    OllamaStatusService,
  ],
})
export class AiModule {}
