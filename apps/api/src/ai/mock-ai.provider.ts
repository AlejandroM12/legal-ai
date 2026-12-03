import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { embedText } from './hash-embedding';
import {
  ChatMessage,
  ChatProvider,
  ChatResult,
  EmbeddingProvider,
  ToolDefinition,
} from './ai.types';

/** Proveedor determinista para tests y CI. No es un modelo: no entiende nada. */
@Injectable()
export class MockAiProvider implements EmbeddingProvider, ChatProvider {
  readonly model: string;
  readonly dimensions: number;
  readonly signature: string;

  constructor(config: ConfigService) {
    this.model = config.get<string>('CHAT_MODEL') ?? 'mock';
    this.dimensions = Number(config.get('EMBEDDING_DIMENSIONS') ?? 64);
    this.signature = `mock|${this.dimensions}`;
  }

  embed(texts: string[]) {
    return Promise.resolve(
      texts.map((text) => embedText(text, this.dimensions)),
    );
  }

  chat(messages: ChatMessage[], tools?: ToolDefinition[]): Promise<ChatResult> {
    const hasToolResult = messages.some((message) => message.role === 'tool');
    const userMessage = [...messages]
      .reverse()
      .find((message) => message.role === 'user');
    const question = userMessage?.content ?? '';

    if (
      tools?.some((tool) => tool.name === 'search_chunks') &&
      !hasToolResult
    ) {
      return Promise.resolve({
        content: '',
        toolCalls: [{ name: 'search_chunks', arguments: { query: question } }],
        promptTokens: null,
        completionTokens: null,
      });
    }

    if (
      messages.some(
        (message) =>
          message.role === 'system' &&
          message.content.includes('TAREA_ANALISIS'),
      )
    ) {
      const content = JSON.stringify(itemsFromBlocks(messages));
      return Promise.resolve({
        content,
        toolCalls: [],
        promptTokens: content.length,
        completionTokens: content.length,
      });
    }

    const prompt = messages
      .filter((message) => message.role === 'tool' || message.role === 'user')
      .map((message) => message.content)
      .join('\n');
    if (prompt.includes('BEGIN EVIDENCE_')) {
      const content = JSON.stringify(answerFromBlocks(question, prompt));
      return Promise.resolve({
        content,
        toolCalls: [],
        promptTokens: question.length,
        completionTokens: content.length,
      });
    }
    const grounded =
      prompt.match(/El[\s\S]{0,240}/)?.[0] ??
      'No hay evidencia suficiente en los documentos.';
    return Promise.resolve({
      content: grounded,
      toolCalls: [],
      promptTokens: question.length,
      completionTokens: grounded.length,
    });
  }
}

const words = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .match(/[\p{L}\p{N}]{4,}/gu) ?? [];

/**
 * Elige la oración de un bloque que más palabras comparte con la pregunta y la
 * cita textualmente. Sin solapamiento se abstiene, como haría un modelo prudente.
 */
function answerFromBlocks(question: string, prompt: string) {
  const asked = new Set(words(question.split('Contextos:')[0]));
  const pattern =
    /BEGIN (EVIDENCE_[0-9a-f]+) (\d+)[^\n]*\n([\s\S]*?)\nEND \1 \2/g;
  let best: { block: number; sentence: string; score: number } | null = null;
  for (const match of prompt.matchAll(pattern)) {
    for (const sentence of match[3].split(/(?<=[.;:!?])\s+/)) {
      const score = words(sentence).filter((word) => asked.has(word)).length;
      if (score > (best?.score ?? 0)) {
        best = { block: Number(match[2]), sentence: sentence.trim(), score };
      }
    }
  }
  if (!best || best.score < 2) {
    return {
      answer: 'El documento no lo indica.',
      evidence: [],
      abstained: true,
    };
  }
  return {
    answer: best.sentence,
    evidence: [{ block: best.block, quote: best.sentence.slice(0, 300) }],
    abstained: false,
  };
}

/** Un item por bloque (hasta tres), citando su primera oración. */
function itemsFromBlocks(messages: ChatMessage[]) {
  const prompt = messages.map((message) => message.content).join('\n');
  const pattern =
    /BEGIN (EVIDENCE_[0-9a-f]+) (\d+)[^\n]*\n([\s\S]*?)\nEND \1 \2/g;
  const items = [...prompt.matchAll(pattern)].slice(0, 3).map((match) => {
    const sentence =
      match[3]
        .split(/(?<=[.;!?])\s+/)
        .map((part) => part.trim())
        .find((part) => part.length >= 20) ?? match[3].trim();
    return {
      label: `Fragmento ${match[2]}`,
      detail: sentence,
      evidence: [{ block: Number(match[2]), quote: sentence.slice(0, 300) }],
    };
  });
  return { items };
}
