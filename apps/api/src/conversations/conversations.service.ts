import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AskResult, RagService } from '../rag/rag.service';
import { PromptTurn } from '../rag/prompt';
import { CreateConversationDto, SendMessageDto } from './conversations.dto';

const DEFAULT_TITLE = 'Nueva conversación';
const HISTORY_MESSAGES = 6;

export interface MessageRecord {
  id: string;
  role: string;
  content: string;
  citations: unknown;
  abstained: boolean;
  verification: string | null;
  warnings: unknown;
  traceId: string | null;
  createdAt: string;
}

export type StreamEvent =
  | { type: 'start'; userMessageId: string }
  | { type: 'status'; stage: 'retrieving' | 'generating' }
  | { type: 'delta'; text: string }
  | { type: 'final'; message: MessageRecord }
  | { type: 'error'; message: string };

@Injectable()
export class ConversationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rag: RagService,
  ) {}

  async list(userId: string, workspaceId?: string) {
    const conversations = await this.prisma.conversation.findMany({
      where: {
        userId,
        ...(workspaceId === 'none'
          ? { workspaceId: null }
          : workspaceId
            ? { workspaceId }
            : {}),
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    return conversations.map((item) => this.toRecord(item));
  }

  async create(userId: string, body: CreateConversationDto) {
    if (body.workspaceId) {
      const workspace = await this.prisma.workspace.findFirst({
        where: { id: body.workspaceId, userId },
      });
      if (!workspace) throw new NotFoundException('Expediente no encontrado');
    }
    await this.assertOwnedDocuments(userId, body.documentIds);
    const conversation = await this.prisma.conversation.create({
      data: {
        userId,
        workspaceId: body.workspaceId ?? null,
        documentIds: body.documentIds ?? [],
        title: body.title?.trim() || DEFAULT_TITLE,
      },
    });
    return this.toRecord(conversation);
  }

  async get(userId: string, id: string) {
    const conversation = await this.require(userId, id);
    const messages = await this.prisma.message.findMany({
      where: { conversationId: id },
      orderBy: { createdAt: 'asc' },
    });
    return {
      ...this.toRecord(conversation),
      messages: messages.map((message) => this.toMessage(message)),
    };
  }

  async rename(userId: string, id: string, title: string) {
    await this.require(userId, id);
    const updated = await this.prisma.conversation.update({
      where: { id },
      data: { title: title.trim() },
    });
    return this.toRecord(updated);
  }

  async remove(userId: string, id: string) {
    await this.require(userId, id);
    await this.prisma.conversation.delete({ where: { id } });
    return { ok: true };
  }

  /**
   * Responde una pregunta dentro de la conversación y emite eventos a medida
   * que avanza. Si el cliente cancela (signal), no se guarda la respuesta.
   */
  async send(
    userId: string,
    id: string,
    body: SendMessageDto,
    emit: (event: StreamEvent) => void,
    signal: AbortSignal,
  ) {
    const conversation = await this.require(userId, id);
    if (body.documentIds) {
      await this.assertOwnedDocuments(userId, body.documentIds);
    }
    const documentIds = body.documentIds ?? conversation.documentIds;

    let question = body.question?.trim() ?? '';
    if (body.regenerate) {
      const last = await this.prisma.message.findFirst({
        where: { conversationId: id, role: 'user' },
        orderBy: { createdAt: 'desc' },
      });
      if (!last) {
        throw new BadRequestException('No hay una pregunta para repetir');
      }
      question = last.content;
      // Se descartan las respuestas posteriores a esa pregunta.
      await this.prisma.message.deleteMany({
        where: {
          conversationId: id,
          role: 'assistant',
          createdAt: { gt: last.createdAt },
        },
      });
      emit({ type: 'start', userMessageId: last.id });
    } else {
      if (question.length < 2) {
        throw new BadRequestException('Pregunta requerida');
      }
      const saved = await this.prisma.message.create({
        data: { conversationId: id, role: 'user', content: question },
      });
      emit({ type: 'start', userMessageId: saved.id });
    }

    const previous = await this.prisma.message.findMany({
      where: { conversationId: id },
      orderBy: { createdAt: 'desc' },
      take: HISTORY_MESSAGES + 1,
    });
    // El primero es la pregunta actual; el resto es el contexto de la charla.
    const history: PromptTurn[] = previous
      .slice(1)
      .reverse()
      .map((message) => ({
        role: message.role === 'user' ? 'user' : 'assistant',
        content: message.content,
      }));

    const result: AskResult = await this.rag.ask(
      userId,
      question,
      {
        documentIds: documentIds.length ? documentIds : undefined,
        workspaceId: conversation.workspaceId ?? undefined,
      },
      {
        history,
        signal,
        onStatus: (stage) => emit({ type: 'status', stage }),
        onDelta: (text) => emit({ type: 'delta', text }),
      },
    );
    if (signal.aborted) return;

    const assistant = await this.prisma.message.create({
      data: {
        conversationId: id,
        role: 'assistant',
        content: result.answer,
        citations: result.citations as unknown as Prisma.InputJsonValue,
        abstained: result.abstained,
        verification: result.verification,
        warnings: result.warnings,
        traceId: result.traceId,
      },
    });
    await this.prisma.conversation.update({
      where: { id },
      data: {
        updatedAt: new Date(),
        ...(body.documentIds ? { documentIds: body.documentIds } : {}),
        ...(conversation.title === DEFAULT_TITLE
          ? { title: question.slice(0, 60) }
          : {}),
      },
    });
    emit({ type: 'final', message: this.toMessage(assistant) });
  }

  private async require(userId: string, id: string) {
    const conversation = await this.prisma.conversation.findFirst({
      where: { id, userId },
    });
    if (!conversation) {
      throw new NotFoundException('Conversación no encontrada');
    }
    return conversation;
  }

  private async assertOwnedDocuments(userId: string, ids?: string[]) {
    if (!ids?.length) return;
    const count = await this.prisma.document.count({
      where: { userId, id: { in: ids } },
    });
    if (count !== new Set(ids).size) {
      throw new NotFoundException('Documento no encontrado');
    }
  }

  private toRecord(item: {
    id: string;
    workspaceId: string | null;
    title: string;
    documentIds: string[];
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      id: item.id,
      workspaceId: item.workspaceId,
      title: item.title,
      documentIds: item.documentIds,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    };
  }

  private toMessage(message: {
    id: string;
    role: string;
    content: string;
    citations: Prisma.JsonValue;
    abstained: boolean;
    verification: string | null;
    warnings: Prisma.JsonValue;
    traceId: string | null;
    createdAt: Date;
  }): MessageRecord {
    return {
      id: message.id,
      role: message.role,
      content: message.content,
      citations: message.citations ?? [],
      abstained: message.abstained,
      verification: message.verification,
      warnings: message.warnings ?? [],
      traceId: message.traceId,
      createdAt: message.createdAt.toISOString(),
    };
  }
}
