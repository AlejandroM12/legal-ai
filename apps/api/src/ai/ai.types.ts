export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolName?: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface ChatResult {
  content: string;
  toolCalls: ToolCall[];
  promptTokens: number | null;
  completionTokens: number | null;
}

export interface EmbedOptions {
  signal?: AbortSignal;
  /** `query` para una pregunta, `document` para un fragmento que se indexa. */
  kind?: 'query' | 'document';
}

export interface ChatOptions {
  signal?: AbortSignal;
  /** Si se pasa, la respuesta se pide en streaming y llega token a token. */
  onToken?: (token: string) => void;
}

export interface EmbeddingProvider {
  readonly dimensions: number;
  /** Identifica modelo y esquema: si cambia, los vectores guardados quedan obsoletos. */
  readonly signature: string;
  embed(texts: string[], options?: EmbedOptions): Promise<number[][]>;
}

export interface ChatProvider {
  readonly model: string;
  chat(
    messages: ChatMessage[],
    tools?: ToolDefinition[],
    options?: ChatOptions,
  ): Promise<ChatResult>;
}
