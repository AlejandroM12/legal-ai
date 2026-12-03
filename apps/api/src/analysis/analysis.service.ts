import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CHAT_PROVIDER } from '../ai/ai.tokens';
import { ChatProvider } from '../ai/ai.types';
import { TraceService } from '../observability/trace.service';
import { EVIDENCE_RULES, renderBlocks, boundary } from '../rag/prompt';
import { EvidenceItem } from '../rag/grounding';
import { Citation, RagService } from '../rag/rag.service';
import {
  ANALYSIS_DISCLAIMER,
  ANALYSIS_TOOLS,
  AnalysisTool,
  toolById,
} from './analysis.tools';
import { parseItems, verifyItems } from './analysis.verify';

export interface AnalysisItem {
  label: string;
  detail: string;
  citations: Citation[];
}

export interface AnalysisResult {
  tool: string;
  title: string;
  documents: Array<{ id: string; filename: string }>;
  items: AnalysisItem[];
  /** Puntos que el modelo propuso y se descartaron por no tener cita verificable. */
  dropped: number;
  note: string | null;
  disclaimer: string;
  traceId: string;
}

@Injectable()
export class AnalysisService {
  constructor(
    private readonly rag: RagService,
    private readonly traces: TraceService,
    private readonly config: ConfigService,
    @Inject(CHAT_PROVIDER) private readonly chat: ChatProvider,
  ) {}

  list() {
    return ANALYSIS_TOOLS.map((tool) => ({
      id: tool.id,
      title: tool.title,
      description: tool.description,
      needsMany: tool.needsMany ?? false,
    }));
  }

  async run(
    userId: string,
    toolId: string,
    documentIds: string[],
    signal?: AbortSignal,
  ): Promise<AnalysisResult> {
    const tool = toolById(toolId);
    if (!tool) throw new NotFoundException('Herramienta desconocida');
    const documents = await this.rag.resolveScope(userId, { documentIds });
    if (documents.length === 0) {
      throw new BadRequestException(
        'Elegí al menos un documento que ya esté indexado.',
      );
    }
    if (tool.needsMany && documents.length < 2) {
      throw new BadRequestException(
        'Esta herramienta compara dos o más documentos.',
      );
    }

    const started = Date.now();
    const evidence = await this.collect(userId, tool, documents, signal);
    if (evidence.length === 0) {
      return this.finish(userId, tool, documents, [], 0, started, 0, 0, {
        note: 'No se encontró texto para analizar en los documentos elegidos.',
      });
    }

    const marker = boundary();
    const system = [
      EVIDENCE_RULES,
      'TAREA_ANALISIS:',
      tool.task,
      'Respondé solo con JSON: {"items":[{"label":"...","detail":"...","evidence":[{"block":1,"quote":"texto copiado literal del bloque"}]}]}.',
      'Cada item necesita al menos una cita en evidence copiada letra por letra (hasta 300 caracteres) del bloque indicado. Si no podés citarlo, no lo incluyas.',
      'Si el documento no contiene lo pedido, respondé {"items":[]}. No inventes datos.',
    ].join(' ');
    const user = `Documentos: ${documents.map((d) => d.filename).join(', ')}\n\nContextos:\n${renderBlocks(evidence, marker)}`;

    const llmStarted = Date.now();
    let raw = '';
    let error: string | null = null;
    let tokens: { prompt: number | null; completion: number | null } = {
      prompt: null,
      completion: null,
    };
    try {
      const result = await this.chat.chat(
        [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        undefined,
        { signal },
      );
      raw = result.content;
      tokens = {
        prompt: result.promptTokens,
        completion: result.completionTokens,
      };
    } catch (caught) {
      if (signal?.aborted) throw caught;
      error = (caught as Error).message;
    }
    const llmMs = Date.now() - llmStarted;

    const parsed = raw ? parseItems(raw) : null;
    const { items, dropped } = verifyItems(parsed ?? [], evidence);
    const located = await Promise.all(
      items.map(async (item) => ({
        label: item.label,
        detail: item.detail,
        citations: await this.rag.locate(item.citations),
      })),
    );
    const note = error
      ? `No se pudo completar el análisis: ${error}`
      : !parsed
        ? 'El modelo no devolvió un resultado legible. Probá de nuevo.'
        : located.length === 0
          ? 'El documento no contiene información verificable para esta herramienta.'
          : null;
    return this.finish(
      userId,
      tool,
      documents,
      located,
      dropped,
      started,
      llmMs,
      evidence.length,
      {
        note,
        error,
        tokens,
      },
    );
  }

  /** Evidencia de cada búsqueda, sin repetir fragmentos, dentro del presupuesto. */
  private async collect(
    userId: string,
    tool: AnalysisTool,
    documents: Array<{ id: string; filename: string }>,
    signal?: AbortSignal,
  ) {
    const budget = Number(this.config.get('ANALYSIS_CHAR_BUDGET') ?? 7000);
    // Cada documento por separado, para que uno no desplace al otro.
    const perDocument = Math.floor(budget / documents.length);
    const merged: EvidenceItem[] = [];
    for (const document of documents) {
      const seen = new Set<string>();
      let used = 0;
      for (const [index, query] of tool.queries.entries()) {
        const gathered = await this.rag.gather(
          userId,
          query,
          [document.id],
          Boolean(tool.opening) && index === 0,
          signal,
        );
        for (const item of gathered.evidence) {
          if (seen.has(item.chunkId)) continue;
          if (used + item.text.length > perDocument && used > 0) continue;
          seen.add(item.chunkId);
          used += item.text.length;
          merged.push(item);
        }
      }
    }
    return merged;
  }

  private async finish(
    userId: string,
    tool: AnalysisTool,
    documents: Array<{ id: string; filename: string }>,
    items: AnalysisItem[],
    dropped: number,
    started: number,
    llmMs: number,
    retrieved: number,
    extra: {
      note?: string | null;
      error?: string | null;
      tokens?: { prompt: number | null; completion: number | null };
    },
  ): Promise<AnalysisResult> {
    const trace = await this.traces.record({
      userId,
      question: `[análisis] ${tool.id}`,
      model: this.chat.model,
      embeddingMs: 0,
      retrievalMs: Math.max(0, Date.now() - started - llmMs),
      llmMs,
      totalMs: Date.now() - started,
      retrievedChunks: retrieved,
      promptTokens: extra.tokens?.prompt ?? null,
      completionTokens: extra.tokens?.completion ?? null,
      tools: tool.id,
      error: extra.error ?? null,
    });
    return {
      tool: tool.id,
      title: tool.title,
      documents,
      items,
      dropped,
      note: extra.note ?? null,
      disclaimer: ANALYSIS_DISCLAIMER,
      traceId: trace.id,
    };
  }
}
