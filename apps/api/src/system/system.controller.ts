import {
  BadRequestException,
  ForbiddenException,
  Body,
  Controller,
  Get,
  Inject,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { cpus, freemem, totalmem } from 'os';
import { CHAT_PROVIDER, EMBEDDING_PROVIDER } from '../ai/ai.tokens';
import { ChatProvider, EmbeddingProvider } from '../ai/ai.types';
import { OllamaStatusService, isInstalled } from '../ai/ollama-status.service';
import { OllamaProvider } from '../ai/ollama.provider';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PROFILES, activeProfile } from '../common/profiles';
import { PrismaService } from '../prisma/prisma.service';
import { VECTOR_STORE } from '../retrieval/vector.tokens';
import { VectorStore } from '../retrieval/vector-store';

class ChatModelDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  model!: string;
}

const GB = 1024 ** 3;

@Controller()
export class SystemController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ollama: OllamaStatusService,
    private readonly config: ConfigService,
    private readonly provider: OllamaProvider,
    @Inject(VECTOR_STORE) private readonly vectors: VectorStore,
    @Inject(CHAT_PROVIDER) private readonly chat: ChatProvider,
    @Inject(EMBEDDING_PROVIDER) private readonly embeddings: EmbeddingProvider,
  ) {}

  /** Disponibilidad de cada dependencia, sin datos sensibles. Sin autenticación. */
  @Get('health/ready')
  async ready() {
    const [database, vectorStore, ollama] = await Promise.all([
      this.prisma.isReachable(),
      this.vectors.ping(),
      this.mockProvider() ? { reachable: true } : this.ollama.check(),
    ]);
    return {
      ok: database && vectorStore && ollama.reachable,
      database,
      vectorStore,
      ollama: ollama.reachable,
    };
  }

  /** Diagnóstico completo para la pantalla de configuración. */
  @Get('system/status')
  @UseGuards(JwtAuthGuard)
  async status() {
    const [database, vectorStore, ollama] = await Promise.all([
      this.prisma.isReachable(),
      this.vectors.ping(),
      this.ollama.check(),
    ]);
    const chatModel = this.chat.model;
    const embeddingModel =
      this.config.get<string>('EMBEDDING_MODEL') ?? 'nomic-embed-text';
    const totalGb = totalmem() / GB;
    const chatInstalled = isInstalled(chatModel, ollama.models);
    const embeddingInstalled = isInstalled(embeddingModel, ollama.models);
    const recommendations: string[] = [];
    if (!ollama.reachable) {
      recommendations.push(
        'Ollama no responde. Abrilo (o corré "ollama serve") y revisá OLLAMA_BASE_URL.',
      );
    } else {
      if (!chatInstalled) {
        recommendations.push(
          `Falta el modelo de chat: ollama pull ${chatModel}`,
        );
      }
      if (!embeddingInstalled) {
        recommendations.push(
          `Falta el modelo de embeddings: ollama pull ${embeddingModel}`,
        );
      }
    }
    if (totalGb < 12) {
      recommendations.push(
        'Con menos de 12 GB de RAM conviene un modelo de 3B (por ejemplo llama3.2:3b) y cerrar otras aplicaciones.',
      );
    }
    const profile = activeProfile();
    return {
      database,
      vectorStore,
      profile: {
        name: profile,
        label: PROFILES[profile].label,
        description: PROFILES[profile].description,
      },
      ollama: {
        ...ollama,
        host: this.ollama.host,
        chatModel,
        chatModelInstalled: chatInstalled,
        embeddingModel,
        embeddingModelInstalled: embeddingInstalled,
        embeddingSignature: this.embeddings.signature,
      },
      limits: {
        maxUploadBytes: Number(
          this.config.get('MAX_UPLOAD_BYTES') ?? 20 * 1024 * 1024,
        ),
        maxPdfPages: Number(this.config.get('MAX_PDF_PAGES') ?? 1000),
        maxOcrPages: Number(this.config.get('MAX_OCR_PAGES') ?? 80),
        chatConcurrency: Number(this.config.get('CHAT_CONCURRENCY') ?? 1),
        ingestConcurrency: Number(this.config.get('INGEST_CONCURRENCY') ?? 1),
        timeoutMs: Number(this.config.get('OLLAMA_TIMEOUT_MS') ?? 600_000),
        contextTokens: Number(this.config.get('OLLAMA_NUM_CTX') ?? 6144),
      },
      hardware: {
        totalMemoryGb: Math.round(totalGb * 10) / 10,
        freeMemoryGb: Math.round((freemem() / GB) * 10) / 10,
        cpuCores: cpus().length,
        cpuModel: cpus()[0]?.model ?? null,
      },
      privacy: {
        // Verdadero solo si el servidor de Ollama es esta misma máquina.
        inferenceIsLocal: [
          'localhost',
          '127.0.0.1',
          '[::1]',
          'host.docker.internal',
        ].includes(
          this.ollama.host.split(':')[0].replace(/^(\[::1\]).*/, '$1'),
        ),
      },
      recommendations,
    };
  }

  /** Cambia el modelo de chat hasta que se reinicie la API. Solo entre los instalados. */
  @Post('system/chat-model')
  @UseGuards(JwtAuthGuard)
  async setChatModel(
    @CurrentUser() user: { userId: string; email: string },
    @Body() body: ChatModelDto,
  ) {
    // El modelo es global del servidor: no lo cambia cualquier usuario.
    if (!(await this.isAdmin(user))) {
      throw new ForbiddenException(
        'Solo el administrador puede cambiar el modelo del servidor.',
      );
    }
    if (this.mockProvider()) {
      throw new BadRequestException('El proveedor de prueba no tiene modelos.');
    }
    const { models, reachable } = await this.ollama.check();
    if (!reachable) throw new BadRequestException('Ollama no responde.');
    const wanted = models.find(
      (model) =>
        model.name === body.model || model.name === `${body.model}:latest`,
    );
    if (!wanted) {
      throw new BadRequestException(
        `El modelo ${body.model} no está instalado. Descargalo con: ollama pull ${body.model}`,
      );
    }
    this.provider.useChatModel(wanted.name);
    return { chatModel: wanted.name };
  }

  /**
   * Administrador: quien figure en ADMIN_EMAILS. Sin esa variable, la cuenta más
   * antigua (el dueño de una instalación local de una sola persona).
   */
  private async isAdmin(user: { userId: string; email: string }) {
    const listed = (this.config.get<string>('ADMIN_EMAILS') ?? '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean);
    if (listed.length > 0) return listed.includes(user.email.toLowerCase());
    const owner = await this.prisma.user.findFirst({
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    return owner?.id === user.userId;
  }

  private mockProvider() {
    return this.config.get('AI_PROVIDER') === 'mock';
  }
}
