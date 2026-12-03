import { documentContext, indexSignature } from './context';
import { resolveStoredFile } from '../common/stored-file';
import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { readFile } from 'fs/promises';
import { PrismaService } from '../prisma/prisma.service';
import { PDF_PARSER, PdfParser } from './pdf-parser';
import { chunkPages } from './chunker';
import { EMBEDDING_PROVIDER } from '../ai/ai.tokens';
import { EmbeddingProvider } from '../ai/ai.types';
import { VECTOR_STORE } from '../retrieval/vector.tokens';
import { VectorStore } from '../retrieval/vector-store';

const EMBED_STEP = 24;

@Injectable()
export class IngestionService implements OnModuleInit {
  private readonly logger = new Logger(IngestionService.name);
  private readonly inFlight = new Set<string>();
  private readonly queue: string[] = [];
  private running = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(EMBEDDING_PROVIDER) private readonly embeddings: EmbeddingProvider,
    @Inject(VECTOR_STORE) private readonly vectors: VectorStore,
    @Inject(PDF_PARSER) private readonly parsePdf: PdfParser,
  ) {}

  async onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    const stuck = await this.prisma.document.findMany({
      where: { status: { in: ['UPLOADED', 'PROCESSING'] } },
      select: { id: true },
    });
    for (const document of stuck) this.enqueue(document.id);
  }

  /**
   * Encola el procesamiento. Por defecto corre un PDF a la vez: el OCR y los
   * embeddings compiten por la misma CPU, y varios a la vez no terminan antes.
   */
  enqueue(documentId: string) {
    if (this.inFlight.has(documentId) || this.queue.includes(documentId))
      return;
    this.queue.push(documentId);
    this.drain();
  }

  private drain() {
    const limit = Number(this.config.get('INGEST_CONCURRENCY') ?? 1);
    while (this.running < limit && this.queue.length > 0) {
      const id = this.queue.shift() as string;
      this.running += 1;
      this.inFlight.add(id);
      void this.process(id).finally(() => {
        this.running -= 1;
        this.inFlight.delete(id);
        this.drain();
      });
    }
  }

  private progress(documentId: string, stage: string, progress: number) {
    return this.prisma.document
      .update({ where: { id: documentId }, data: { stage, progress } })
      .catch(() => undefined);
  }

  /**
   * Indexa un documento sin dejarlo a medias: los vectores nuevos se suben
   * antes de tocar nada, el cambio en PostgreSQL es una transacción y los
   * vectores viejos se borran al final. Si algo falla antes del cambio, el
   * índice anterior queda intacto y utilizable.
   */
  async process(documentId: string) {
    const document = await this.prisma.document.findUnique({
      where: { id: documentId },
    });
    if (!document) return;
    const previous = await this.prisma.chunk.findMany({
      where: { documentId },
      select: { id: true },
    });
    await this.prisma.document.update({
      where: { id: documentId },
      data: {
        status: 'PROCESSING',
        errorMessage: null,
        stage: 'reading',
        progress: 2,
      },
    });
    const newIds: string[] = [];
    let uploaded = false;
    try {
      const buffer = await readFile(
        resolveStoredFile(
          document.storagePath,
          this.config.get<string>('STORAGE_DIR') ?? './storage',
        ),
      );
      const pages = await this.parsePdf(buffer, {
        maxPages: Number(this.config.get('MAX_PDF_PAGES') ?? 1000),
        maxOcrPages: Number(this.config.get('MAX_OCR_PAGES') ?? 80),
      });
      const drafts = chunkPages(
        pages,
        Number(this.config.get('CHUNK_SIZE') ?? 1200),
        Number(this.config.get('CHUNK_OVERLAP') ?? 150),
      );
      if (!drafts.length) {
        throw new Error(
          'El PDF no tiene texto legible. Si es una foto, el reconocimiento tampoco encontró letras.',
        );
      }
      const context = documentContext(document.filename, pages);
      // La primera unidad ya trae la apertura del documento: no se repite.
      const contextOf = (draft: { page: number; chunkIndex: number }) =>
        draft.chunkIndex === 0 ? null : context;
      await this.progress(documentId, 'embedding', 30);
      await this.vectors.ensureCollection(this.embeddings.dimensions);
      const vectors: number[][] = [];
      for (let start = 0; start < drafts.length; start += EMBED_STEP) {
        const slice = drafts.slice(start, start + EMBED_STEP);
        vectors.push(
          ...(await this.embeddings.embed(
            slice.map((draft) => {
              const header = contextOf(draft);
              return header
                ? `${header}
${draft.text}`
                : draft.text;
            }),
            { kind: 'document' },
          )),
        );
        await this.progress(
          documentId,
          'embedding',
          30 + Math.round((vectors.length / drafts.length) * 60),
        );
      }
      const chunks = drafts.map((draft) => ({ ...draft, id: randomUUID() }));
      newIds.push(...chunks.map((chunk) => chunk.id));
      uploaded = true;
      await this.vectors.upsert(
        chunks.map((chunk, index) => ({
          id: chunk.id,
          vector: vectors[index],
          payload: {
            user_id: document.userId,
            document_id: documentId,
            page: chunk.page,
            chunk_id: chunk.id,
            text: chunk.text,
          },
        })),
      );
      await this.progress(documentId, 'saving', 95);
      await this.prisma.$transaction([
        this.prisma.documentPage.deleteMany({ where: { documentId } }),
        this.prisma.chunk.deleteMany({ where: { documentId } }),
        this.prisma.documentPage.createMany({
          data: pages.map((page) => ({
            documentId,
            page: page.page,
            label: page.label ?? null,
            ocr: page.ocr ?? false,
            text: page.text,
          })),
        }),
        this.prisma.chunk.createMany({
          data: chunks.map((chunk) => ({
            id: chunk.id,
            documentId,
            userId: document.userId,
            page: chunk.page,
            chunkIndex: chunk.chunkIndex,
            heading: chunk.heading,
            context: contextOf(chunk),
            text: chunk.text,
          })),
        }),
        this.prisma.document.update({
          where: { id: documentId },
          data: {
            status: 'PROCESSED',
            errorMessage: null,
            stage: null,
            progress: 100,
            pageCount: pages.length,
            chunkCount: chunks.length,
            ocrPages: pages.filter((page) => page.ocr).length,
            embeddingModel: indexSignature(this.embeddings.signature),
            indexedAt: new Date(),
          },
        }),
      ]);
      if (previous.length) {
        await this.vectors
          .deleteByIds(previous.map((chunk) => chunk.id))
          .catch((error: Error) =>
            this.logger.warn(
              `No se borraron vectores viejos: ${error.message}`,
            ),
          );
      }
    } catch (error) {
      const message = friendlyError(error as Error);
      this.logger.error(`Ingesta fallida ${documentId}: ${message}`);
      if (uploaded) {
        await this.vectors.deleteByIds(newIds).catch(() => undefined);
      }
      const kept = previous.length > 0;
      await this.prisma.document
        .update({
          where: { id: documentId },
          data: {
            status: kept ? 'PROCESSED' : 'FAILED',
            stage: null,
            progress: 0,
            errorMessage: kept
              ? `La reindexación falló y se conserva el índice anterior: ${message}`
              : message,
          },
        })
        .catch(() => undefined);
    }
  }
}

function friendlyError(error: Error) {
  if (error.name === 'PasswordException') {
    return 'El PDF está protegido con contraseña. Quitá la protección y volvé a subirlo.';
  }
  if (error.name === 'InvalidPDFException') {
    return 'El archivo está dañado o no es un PDF válido.';
  }
  return error.message;
}
