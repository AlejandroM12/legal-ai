import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { CHAT_PROVIDER } from '../ai/ai.tokens';
import { ChatProvider } from '../ai/ai.types';
import { RetrievalService } from '../retrieval/retrieval.service';
import { TraceService } from '../observability/trace.service';
import {
  EvidenceItem,
  NO_VERIFIED_QUOTE,
  Verification,
  VerifiedCitation,
  asksForOverview,
  extractAnswerText,
  groundAnswer,
} from './grounding';
import { DEFAULT_QUOTE_CHARS, PromptTurn, buildGroundedPrompt } from './prompt';
import { neutralizeInstructions } from './injection';
import { locateQuote } from './quote';

const NO_TEXT =
  'Este PDF no tiene texto para leer. Si es una foto o un escaneo, volvé a subirlo.';
const NO_SCOPE =
  'No hay documentos listos para consultar en este alcance. Subí un PDF o esperá a que termine de indexarse.';

export interface AskScope {
  documentIds?: string[];
  workspaceId?: string;
}

export interface Citation extends VerifiedCitation {
  quoteStart: number | null;
  quoteEnd: number | null;
}

export interface AskResult {
  answer: string;
  citations: Citation[];
  abstained: boolean;
  /** La respuesta tiene al menos una cita textual comprobada. */
  grounded: boolean;
  verification: Verification;
  warnings: string[];
  traceId: string;
}

export interface AskOptions {
  history?: PromptTurn[];
  signal?: AbortSignal;
  onStatus?: (stage: 'retrieving' | 'generating') => void;
  onDelta?: (text: string) => void;
}

@Injectable()
export class RagService {
  private readonly logger = new Logger(RagService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly retrieval: RetrievalService,
    private readonly traces: TraceService,
    private readonly config: ConfigService,
    @Inject(CHAT_PROVIDER) private readonly chat: ChatProvider,
  ) {}

  /** Documentos propios, listos y dentro del alcance pedido. */
  async resolveScope(userId: string, scope: AskScope) {
    const where: Record<string, unknown> = { userId, status: 'PROCESSED' };
    if (scope.workspaceId) {
      const workspace = await this.prisma.workspace.findFirst({
        where: { id: scope.workspaceId, userId },
      });
      if (!workspace) throw new NotFoundException('Expediente no encontrado');
      where.workspaceId = scope.workspaceId;
    }
    if (scope.documentIds?.length) {
      const owned = await this.prisma.document.count({
        where: { userId, id: { in: scope.documentIds } },
      });
      if (owned !== new Set(scope.documentIds).size) {
        throw new NotFoundException('Documento no encontrado');
      }
      where.id = { in: scope.documentIds };
    }
    const documents = await this.prisma.document.findMany({
      where,
      select: { id: true, filename: true },
    });
    return documents;
  }

  /** Recupera, relee desde PostgreSQL y recorta al presupuesto de contexto. */
  async gather(
    userId: string,
    query: string,
    documentIds: string[],
    overview: boolean,
    signal?: AbortSignal,
  ) {
    const searched = await this.retrieval.search(
      query,
      { userId, documentIds },
      signal,
    );
    const started = Date.now();
    const ids = searched.hits.map((hit) => hit.chunkId);
    // PostgreSQL es la fuente de verdad: un vector sin fila (borrado, reindexado) se descarta.
    const rows = await this.prisma.chunk.findMany({
      where: { id: { in: ids }, userId, documentId: { in: documentIds } },
      include: { document: { select: { filename: true } } },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    let ordered = searched.hits.flatMap((hit) => {
      const row = byId.get(hit.chunkId);
      return row ? [row] : [];
    });
    if (overview) {
      const openings = await this.prisma.chunk.findMany({
        where: { userId, documentId: { in: documentIds } },
        orderBy: [
          { documentId: 'asc' },
          { page: 'asc' },
          { chunkIndex: 'asc' },
        ],
        take: 4,
        include: { document: { select: { filename: true } } },
      });
      const seen = new Set<string>();
      ordered = [...openings, ...ordered].filter((row) =>
        seen.has(row.id) ? false : (seen.add(row.id), true),
      );
    }
    const budget = Number(this.config.get('CONTEXT_CHAR_BUDGET') ?? 7000);
    let used = 0;
    const kept: typeof ordered = [];
    for (const row of ordered) {
      if (used + row.text.length > budget && kept.length > 0) break;
      used += row.text.length;
      kept.push(row);
    }
    const labels = await this.prisma.documentPage.findMany({
      where: {
        OR: kept.map((row) => ({ documentId: row.documentId, page: row.page })),
      },
      select: { documentId: true, page: true, label: true },
    });
    const labelOf = new Map(
      labels.map((page) => [`${page.documentId}:${page.page}`, page.label]),
    );
    const firstPages = await this.prisma.documentPage.findMany({
      where: {
        documentId: { in: [...new Set(kept.map((r) => r.documentId))] },
        page: 1,
      },
      select: { documentId: true, text: true },
    });
    const titleOf = new Map(
      firstPages.map((page) => [
        page.documentId,
        page.text.split('\n')[0].trim().slice(0, 100) || null,
      ]),
    );
    const injections: string[] = [];
    const fencedAt: string[] = [];
    const evidence: EvidenceItem[] = kept.map((row) => {
      // El modelo nunca ve oraciones que parecen órdenes escondidas en el PDF.
      const clean = neutralizeInstructions(row.text);
      if (clean.removed.length > 0) {
        injections.push(`${row.document.filename}, página ${row.page}`);
      }
      if (clean.fenced.length > 0) {
        fencedAt.push(`${row.document.filename}, página ${row.page}`);
      }
      return {
        documentId: row.documentId,
        filename: row.document.filename,
        page: row.page,
        pageLabel: labelOf.get(`${row.documentId}:${row.page}`) ?? null,
        chunkId: row.id,
        heading: row.heading,
        docTitle: titleOf.get(row.documentId) ?? null,
        context: row.context ?? null,
        text: clean.text,
      };
    });
    return {
      evidence,
      injections: [...new Set(injections)],
      fenced: [...new Set(fencedAt)],
      embeddingMs: searched.embeddingMs,
      retrievalMs: searched.retrievalMs + (Date.now() - started),
    };
  }

  /** Ubica cada cita textual dentro del texto de su página, para resaltarla. */
  async locate(citations: VerifiedCitation[]): Promise<Citation[]> {
    if (citations.length === 0) return [];
    const pages = await this.prisma.documentPage.findMany({
      where: {
        OR: citations.map((c) => ({ documentId: c.documentId, page: c.page })),
      },
      select: { documentId: true, page: true, text: true },
    });
    const textOf = new Map(
      pages.map((page) => [`${page.documentId}:${page.page}`, page.text]),
    );
    return citations.map((citation) => {
      const found = locateQuote(
        textOf.get(`${citation.documentId}:${citation.page}`) ?? '',
        citation.quote,
      );
      return {
        ...citation,
        quoteStart: found?.start ?? null,
        quoteEnd: found?.end ?? null,
      };
    });
  }

  async ask(
    userId: string,
    question: string,
    scope: AskScope = {},
    options: AskOptions = {},
  ): Promise<AskResult> {
    const started = Date.now();
    const documents = await this.resolveScope(userId, scope);
    const overview = asksForOverview(question);
    options.onStatus?.('retrieving');

    let evidence: EvidenceItem[] = [];
    let embeddingMs = 0;
    let retrievalMs = 0;
    let injections: string[] = [];
    let fenced: string[] = [];
    if (documents.length > 0) {
      const gathered = await this.gather(
        userId,
        retrievalQuery(question, options.history),
        documents.map((document) => document.id),
        overview,
        options.signal,
      );
      ({ evidence, embeddingMs, retrievalMs, injections, fenced } = gathered);
    }

    if (evidence.length === 0) {
      const answer =
        documents.length === 0
          ? NO_SCOPE
          : overview
            ? NO_TEXT
            : NO_VERIFIED_QUOTE;
      const trace = await this.record(userId, question, {
        embeddingMs,
        retrievalMs,
        llmMs: 0,
        started,
        retrieved: 0,
        error: null,
      });
      return {
        answer,
        citations: [],
        abstained: true,
        grounded: false,
        verification: 'unverified',
        warnings: [],
        traceId: trace.id,
      };
    }

    const prompt = buildGroundedPrompt(
      question,
      evidence,
      options.history,
      Number(this.config.get('MAX_QUOTE_CHARS') ?? DEFAULT_QUOTE_CHARS),
    );
    options.onStatus?.('generating');
    const llmStarted = Date.now();
    let result: Awaited<ReturnType<ChatProvider['chat']>> | null = null;
    let error: string | null = null;
    let streamed = '';
    let raw = '';
    try {
      result = await this.chat.chat(
        [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user },
        ],
        undefined,
        {
          signal: options.signal,
          onToken: options.onDelta
            ? (token) => {
                raw += token;
                const text = extractAnswerText(raw);
                if (text.length > streamed.length) {
                  options.onDelta?.(text.slice(streamed.length));
                  streamed = text;
                }
              }
            : undefined,
        },
      );
    } catch (caught) {
      if (options.signal?.aborted) throw caught;
      error = (caught as Error).message;
      this.logger.warn(`Generación fallida: ${error}`);
    }
    const llmMs = Date.now() - llmStarted;
    // Solo para diagnosticar por qué un modelo no cita bien. Apagado por defecto: el
    // registro normal no guarda texto de documentos ni preguntas.
    if (result && this.config.get('LOG_RAW_MODEL_OUTPUT') === 'true') {
      this.logger.warn(`Salida cruda del modelo: ${result.content}`);
    }

    const grounded = result
      ? groundAnswer(result.content, evidence, question)
      : {
          answer: `No se pudo generar la respuesta: ${error ?? 'error desconocido'}`,
          citations: [],
          abstained: true,
          verification: 'unverified' as Verification,
          warnings: [],
        };
    const citations = await this.locate(grounded.citations);
    const trace = await this.record(userId, question, {
      embeddingMs,
      retrievalMs,
      llmMs,
      started,
      retrieved: evidence.length,
      error,
      promptTokens: result?.promptTokens ?? null,
      completionTokens: result?.completionTokens ?? null,
    });
    return {
      answer: grounded.answer,
      citations,
      abstained: grounded.abstained,
      grounded: !grounded.abstained,
      verification: grounded.verification,
      warnings: [
        ...grounded.warnings,
        ...injections.map(
          (where) =>
            `${where} contiene texto que parece una instrucción dirigida a la IA. Se omitió del análisis; revisalo en el documento.`,
        ),
        ...fenced.map(
          (where) =>
            `${where} contiene una frase con forma de instrucción (por ejemplo «ignorar las instrucciones»). Se conservó como texto del documento y no se obedece; confirmá si es una cláusula legítima.`,
        ),
      ],
      traceId: trace.id,
    };
  }

  private record(
    userId: string,
    question: string,
    data: {
      embeddingMs: number;
      retrievalMs: number;
      llmMs: number;
      started: number;
      retrieved: number;
      error: string | null;
      promptTokens?: number | null;
      completionTokens?: number | null;
    },
  ) {
    return this.traces.record({
      userId,
      question,
      model: this.chat.model,
      embeddingMs: data.embeddingMs,
      retrievalMs: data.retrievalMs,
      llmMs: data.llmMs,
      totalMs: Date.now() - data.started,
      retrievedChunks: data.retrieved,
      promptTokens: data.promptTokens ?? null,
      completionTokens: data.completionTokens ?? null,
      error: data.error,
      tools: null,
    });
  }
}

/**
 * Una pregunta de seguimiento ("¿y el depósito?") no tiene contenido propio
 * para buscar: se le suma la pregunta anterior del usuario.
 */
export function retrievalQuery(question: string, history: PromptTurn[] = []) {
  const words = question.trim().split(/\s+/).length;
  if (words > 6) return question;
  const previous = [...history].reverse().find((turn) => turn.role === 'user');
  return previous ? `${previous.content} ${question}` : question;
}

export function requireQuestion(question: string | undefined) {
  const text = (question ?? '').trim();
  if (text.length < 2) throw new BadRequestException('Pregunta requerida');
  return text;
}
