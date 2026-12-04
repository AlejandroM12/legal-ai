import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { cpus } from 'os';
import {
  ChatMessage,
  ChatOptions,
  ChatProvider,
  ChatResult,
  EmbedOptions,
  EmbeddingProvider,
  ToolCall,
  ToolDefinition,
} from './ai.types';

/** Cola simple: deja pasar `limit` tareas a la vez y encola el resto. */
class Gate {
  private active = 0;
  private waiting: Array<() => void> = [];
  constructor(private readonly limit: number) {}

  async run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    while (this.active >= this.limit) {
      await new Promise<void>((resolve, reject) => {
        const wake = () => resolve();
        this.waiting.push(wake);
        signal?.addEventListener('abort', () => {
          this.waiting = this.waiting.filter((item) => item !== wake);
          reject(new Error('Cancelado'));
        });
      });
    }
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      this.waiting.shift()?.();
    }
  }
}

interface OllamaChatChunk {
  message?: {
    content?: string;
    tool_calls?: Array<{
      function?: { name?: string; arguments?: Record<string, unknown> };
    }>;
  };
  done?: boolean;
  prompt_eval_count?: number;
  eval_count?: number;
}

@Injectable()
export class OllamaProvider
  implements EmbeddingProvider, ChatProvider, OnApplicationBootstrap
{
  private readonly logger = new Logger(OllamaProvider.name);
  private currentModel: string;
  readonly dimensions: number;
  readonly signature: string;
  private readonly baseUrl: string;
  private readonly embeddingModel: string;
  private readonly timeoutMs: number;
  private readonly numCtx: number;
  private readonly temperature: number;
  private readonly keepAlive: string;
  private readonly warmupEnabled: boolean;
  private readonly numThread: number | undefined;
  private readonly batchSize: number;
  private readonly queryPrefix: string;
  private readonly documentPrefix: string;
  private readonly chatGate: Gate;
  private readonly embedGate = new Gate(1);

  constructor(config: ConfigService) {
    this.baseUrl = (
      config.get<string>('OLLAMA_BASE_URL') ?? 'http://localhost:11434'
    ).replace(/\/$/, '');
    this.currentModel = config.get<string>('CHAT_MODEL') ?? 'llama3.1';
    this.embeddingModel =
      config.get<string>('EMBEDDING_MODEL') ?? 'nomic-embed-text';
    this.dimensions = Number(config.get('EMBEDDING_DIMENSIONS') ?? 768);
    this.timeoutMs = Number(config.get('OLLAMA_TIMEOUT_MS') ?? 600_000);
    this.numCtx = Number(config.get('OLLAMA_NUM_CTX') ?? 6144);
    this.temperature = Number(config.get('CHAT_TEMPERATURE') ?? 0.1);
    this.keepAlive = config.get<string>('OLLAMA_KEEP_ALIVE') ?? '10m';
    this.warmupEnabled = config.get<string>('OLLAMA_WARMUP') !== 'false';
    // "logical" = todos los hilos lógicos. Ollama por defecto usa menos (en un Ryzen 5 5600G,
    // 12 hilos dieron ~30 % más de lectura del prompt que el valor automático).
    const threads = config.get<string>('OLLAMA_NUM_THREAD');
    this.numThread =
      threads === 'logical'
        ? cpus().length
        : threads && Number(threads) > 0
          ? Number(threads)
          : undefined;
    this.batchSize = Number(config.get('EMBED_BATCH_SIZE') ?? 16);
    this.chatGate = new Gate(Number(config.get('CHAT_CONCURRENCY') ?? 1));
    // nomic-embed-text se entrenó con prefijos de tarea; sin ellos rinde peor.
    const nomic = this.embeddingModel.startsWith('nomic-embed-text');
    this.queryPrefix =
      config.get<string>('EMBEDDING_QUERY_PREFIX') ??
      (nomic ? 'search_query: ' : '');
    this.documentPrefix =
      config.get<string>('EMBEDDING_DOCUMENT_PREFIX') ??
      (nomic ? 'search_document: ' : '');
    this.signature = `${this.embeddingModel}|${this.dimensions}|${this.queryPrefix ? 'prefix' : 'plain'}`;
  }

  /**
   * Carga los modelos en memoria al arrancar para que la primera pregunta no pague la
   * carga en frío (11 a 21 s medidos en el equipo de referencia). No bloquea el arranque
   * ni falla si Ollama todavía no está. Se apaga con OLLAMA_WARMUP=false.
   */
  onApplicationBootstrap() {
    if (this.warmupEnabled) void this.warmUp();
  }

  async warmUp() {
    const post = async (path: string, body: object) => {
      try {
        const response = await fetch(`${this.baseUrl}${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...body, keep_alive: this.keepAlive }),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        return response.ok;
      } catch (error) {
        this.logger.debug(
          `Calentamiento omitido (${path}): ${(error as Error).message}`,
        );
        return false;
      }
    };
    // Primero los embeddings (livianos); después el modelo de chat, con el mismo contexto de uso.
    const embeddings = await post('/api/embed', {
      model: this.embeddingModel,
      input: [''],
    });
    const chat = await post('/api/generate', {
      model: this.currentModel,
      prompt: '',
      stream: false,
      options: this.modelOptions(),
    });
    return { embeddings, chat };
  }

  /** Modelo de chat en uso. Puede cambiarse en caliente desde Configuración. */
  get model() {
    return this.currentModel;
  }

  useChatModel(name: string) {
    this.currentModel = name;
  }

  /**
   * Opciones del modelo. Tienen que ser las mismas en el calentamiento y en cada pregunta:
   * si cambian, Ollama descarta el modelo cargado y lo vuelve a cargar.
   */
  private modelOptions() {
    return {
      num_ctx: this.numCtx,
      ...(this.numThread ? { num_thread: this.numThread } : {}),
    };
  }

  private signalFor(external?: AbortSignal) {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    return external ? AbortSignal.any([timeout, external]) : timeout;
  }

  async embed(texts: string[], options: EmbedOptions = {}) {
    const prefix =
      options.kind === 'query' ? this.queryPrefix : this.documentPrefix;
    const output: number[][] = [];
    for (let start = 0; start < texts.length; start += this.batchSize) {
      const batch = texts
        .slice(start, start + this.batchSize)
        .map((text) => `${prefix}${text}`);
      output.push(...(await this.embedBatch(batch, options.signal)));
    }
    return output;
  }

  private async embedBatch(input: string[], external?: AbortSignal) {
    let lastError: Error | null = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.embedGate.run(async () => {
          const response = await fetch(`${this.baseUrl}/api/embed`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              model: this.embeddingModel,
              input,
              keep_alive: this.keepAlive,
            }),
            signal: this.signalFor(external),
          });
          if (!response.ok) {
            const body = await response.text();
            throw new Error(`Ollama embed ${response.status}: ${body}`);
          }
          const payload = (await response.json()) as { embeddings: number[][] };
          return payload.embeddings;
        }, external);
      } catch (error) {
        lastError = error as Error;
        if (external?.aborted) break;
        this.logger.warn(
          `Embedding intento ${attempt + 1}: ${lastError.message}`,
        );
        await new Promise((resolve) =>
          setTimeout(resolve, 500 * (attempt + 1)),
        );
      }
    }
    throw new Error(
      `No se pudieron generar embeddings con Ollama (modelo ${this.embeddingModel}). ¿Está corriendo y descargaste el modelo? ${lastError?.message ?? ''}`.trim(),
    );
  }

  chat(
    messages: ChatMessage[],
    tools?: ToolDefinition[],
    options: ChatOptions = {},
  ): Promise<ChatResult> {
    return this.chatGate.run(
      () => this.chatNow(messages, tools, options),
      options.signal,
    );
  }

  private async chatNow(
    messages: ChatMessage[],
    tools: ToolDefinition[] | undefined,
    options: ChatOptions,
  ): Promise<ChatResult> {
    const streaming = Boolean(options.onToken);
    const response = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        stream: streaming,
        keep_alive: this.keepAlive,
        options: { ...this.modelOptions(), temperature: this.temperature },
        ...(tools?.length ? {} : { format: 'json' }),
        messages: messages.map((message) => ({
          role: message.role,
          content: message.content,
        })),
        tools: tools?.map((tool) => ({
          type: 'function',
          function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters,
          },
        })),
      }),
      signal: this.signalFor(options.signal),
    });
    if (!response.ok) {
      const body = await response.text();
      this.logger.error(`Ollama chat ${response.status}: ${body}`);
      throw new Error(
        response.status === 404
          ? `Ollama no tiene el modelo ${this.model}. Descargalo con: ollama pull ${this.model}`
          : 'Ollama no pudo responder',
      );
    }
    const chunks: OllamaChatChunk[] = [];
    if (streaming && response.body) {
      const decoder = new TextDecoder();
      let pending = '';
      for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
        pending += decoder.decode(part, { stream: true });
        let newline = pending.indexOf('\n');
        while (newline >= 0) {
          const line = pending.slice(0, newline).trim();
          pending = pending.slice(newline + 1);
          if (line) {
            const chunk = JSON.parse(line) as OllamaChatChunk;
            chunks.push(chunk);
            if (chunk.message?.content)
              options.onToken?.(chunk.message.content);
          }
          newline = pending.indexOf('\n');
        }
      }
    } else {
      chunks.push((await response.json()) as OllamaChatChunk);
    }
    const toolCalls: ToolCall[] = chunks
      .flatMap((chunk) => chunk.message?.tool_calls ?? [])
      .map((call) => ({
        name: call.function?.name ?? '',
        arguments: call.function?.arguments ?? {},
      }))
      .filter((call) => call.name);
    const last = chunks.at(-1);
    return {
      content: chunks.map((chunk) => chunk.message?.content ?? '').join(''),
      toolCalls,
      promptTokens: last?.prompt_eval_count ?? null,
      completionTokens: last?.eval_count ?? null,
    };
  }
}
