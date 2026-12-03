import { indexSignature } from '../ingestion/context';
import { resolveStoredFile } from '../common/stored-file';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { createReadStream } from 'fs';
import { mkdir, writeFile, unlink } from 'fs/promises';
import { join } from 'path';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PdfUpload, validatePdfUpload } from './validate-upload';
import { IngestionService } from '../ingestion/ingestion.service';
import { VECTOR_STORE } from '../retrieval/vector.tokens';
import { VectorStore } from '../retrieval/vector-store';
import { EMBEDDING_PROVIDER } from '../ai/ai.tokens';
import { EmbeddingProvider } from '../ai/ai.types';
import { UpdateDocumentDto } from './documents.dto';

type DocumentRow = Awaited<ReturnType<PrismaService['document']['findFirst']>> &
  object;

export interface DocumentFilter {
  query?: string;
  status?: string;
  /** `none` lista los documentos sin expediente. */
  workspaceId?: string;
}

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly ingestion: IngestionService,
    @Inject(VECTOR_STORE) private readonly vectors: VectorStore,
    @Inject(EMBEDDING_PROVIDER) private readonly embeddings: EmbeddingProvider,
  ) {}

  async create(userId: string, file: PdfUpload, workspaceId?: string) {
    const maxBytes = Number(
      this.config.get('MAX_UPLOAD_BYTES') ?? 20 * 1024 * 1024,
    );
    const filename = validatePdfUpload(file, maxBytes);
    if (workspaceId) await this.requireWorkspace(userId, workspaceId);

    // Mismo contenido, mismo usuario: no se vuelve a indexar.
    const contentHash = createHash('sha256').update(file.buffer).digest('hex');
    const existing = await this.prisma.document.findFirst({
      where: { userId, contentHash },
    });
    if (existing) return { ...this.toRecord(existing), duplicate: true };

    const document = await this.prisma.document.create({
      data: {
        userId,
        filename,
        status: 'UPLOADED',
        mimeType: 'application/pdf',
        size: file.size,
        storagePath: 'pending',
        contentHash,
        workspaceId: workspaceId ?? null,
        stage: 'queued',
      },
    });
    const directory = join(
      this.config.get<string>('STORAGE_DIR') ?? './storage',
      userId,
    );
    await mkdir(directory, { recursive: true });
    const storagePath = join(directory, `${document.id}.pdf`);
    await writeFile(storagePath, file.buffer);
    const saved = await this.prisma.document.update({
      where: { id: document.id },
      data: { storagePath },
    });
    await this.audit.log(userId, 'upload', 'document', document.id, {
      filename,
    });
    this.ingestion.enqueue(saved.id);
    return { ...this.toRecord(saved), duplicate: false };
  }

  async list(userId: string, filter: DocumentFilter = {}) {
    const where: Prisma.DocumentWhereInput = { userId };
    if (filter.query?.trim()) {
      where.filename = { contains: filter.query.trim(), mode: 'insensitive' };
    }
    if (filter.status) {
      where.status = filter.status as Prisma.DocumentWhereInput['status'];
    }
    if (filter.workspaceId === 'none') where.workspaceId = null;
    else if (filter.workspaceId) where.workspaceId = filter.workspaceId;
    const documents = await this.prisma.document.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });
    return documents.map((document) => this.toRecord(document));
  }

  async get(userId: string, id: string) {
    return this.toRecord(await this.requireOwned(userId, id));
  }

  async update(userId: string, id: string, body: UpdateDocumentDto) {
    await this.requireOwned(userId, id);
    const data: Prisma.DocumentUncheckedUpdateInput = {};
    if (body.filename !== undefined) {
      const name = body.filename.replace(/[/\\\0]/g, '').trim();
      if (!name || name.length > 255) {
        throw new BadRequestException('Nombre inválido');
      }
      data.filename = name;
    }
    if (body.workspaceId !== undefined) {
      if (body.workspaceId !== null) {
        await this.requireWorkspace(userId, body.workspaceId);
      }
      data.workspaceId = body.workspaceId;
    }
    const updated = await this.prisma.document.update({
      where: { id },
      data,
    });
    await this.audit.log(userId, 'update', 'document', id);
    return this.toRecord(updated);
  }

  async pages(userId: string, id: string) {
    await this.requireOwned(userId, id);
    const pages = await this.prisma.documentPage.findMany({
      where: { documentId: id },
      orderBy: { page: 'asc' },
    });
    return pages.map((page) => ({
      page: page.page,
      label: page.label,
      ocr: page.ocr,
      text: page.text,
    }));
  }

  async page(userId: string, id: string, page: number) {
    await this.requireOwned(userId, id);
    const found = await this.prisma.documentPage.findFirst({
      where: { documentId: id, page },
    });
    if (!found) throw new NotFoundException('Página no encontrada');
    return {
      page: found.page,
      label: found.label,
      ocr: found.ocr,
      text: found.text,
    };
  }

  async chunks(userId: string, id: string) {
    await this.requireOwned(userId, id);
    const chunks = await this.prisma.chunk.findMany({
      where: { documentId: id, userId },
      orderBy: { chunkIndex: 'asc' },
    });
    return chunks.map((chunk) => ({
      id: chunk.id,
      documentId: chunk.documentId,
      page: chunk.page,
      chunkIndex: chunk.chunkIndex,
      heading: chunk.heading,
      text: chunk.text,
    }));
  }

  private fileOf(document: { storagePath: string }) {
    return resolveStoredFile(
      document.storagePath,
      this.config.get<string>('STORAGE_DIR') ?? './storage',
    );
  }

  /** El PDF original, para el visor. Solo el dueño puede leerlo. */
  async file(userId: string, id: string) {
    const document = await this.requireOwned(userId, id);
    return { document, stream: createReadStream(this.fileOf(document)) };
  }

  async reprocess(userId: string, id: string) {
    const document = await this.requireOwned(userId, id);
    await this.prisma.document.update({
      where: { id },
      data: { status: 'PROCESSING', errorMessage: null, stage: 'queued' },
    });
    this.ingestion.enqueue(id);
    return this.toRecord({
      ...document,
      status: 'PROCESSING',
      errorMessage: null,
      stage: 'queued',
    });
  }

  /**
   * Reindexa los documentos cuyo modelo de embeddings ya no es el configurado.
   * Con `all` reindexa todos: sirve para reconstruir los vectores desde los
   * PDF originales después de restaurar un backup sin la base vectorial.
   */
  async reindexStale(userId: string, all = false) {
    const documents = await this.prisma.document.findMany({
      where: {
        userId,
        status: 'PROCESSED',
        ...(all
          ? {}
          : {
              OR: [
                { embeddingModel: null },
                {
                  embeddingModel: {
                    not: indexSignature(this.embeddings.signature),
                  },
                },
              ],
            }),
      },
      select: { id: true },
    });
    for (const document of documents) {
      await this.prisma.document.update({
        where: { id: document.id },
        data: { status: 'PROCESSING', stage: 'queued', errorMessage: null },
      });
      this.ingestion.enqueue(document.id);
    }
    return { queued: documents.length };
  }

  async remove(userId: string, id: string) {
    const document = await this.requireOwned(userId, id);
    await this.vectors.deleteByDocument(id, userId);
    await this.prisma.document.delete({ where: { id } });
    await unlink(this.fileOf(document)).catch(() => undefined);
    await this.audit.log(userId, 'delete', 'document', id);
    return { ok: true };
  }

  async requireOwned(userId: string, id: string) {
    const document = await this.prisma.document.findFirst({
      where: { id, userId },
    });
    if (!document) throw new NotFoundException('Documento no encontrado');
    return document;
  }

  private async requireWorkspace(userId: string, workspaceId: string) {
    const workspace = await this.prisma.workspace.findFirst({
      where: { id: workspaceId, userId },
    });
    if (!workspace) throw new NotFoundException('Expediente no encontrado');
  }

  private toRecord(document: DocumentRow) {
    return {
      id: document.id,
      userId: document.userId,
      filename: document.filename,
      status: document.status,
      mimeType: document.mimeType,
      size: document.size,
      errorMessage: document.errorMessage,
      createdAt: document.createdAt.toISOString(),
      workspaceId: document.workspaceId,
      pageCount: document.pageCount,
      chunkCount: document.chunkCount,
      ocrPages: document.ocrPages,
      stage: document.stage,
      progress: document.progress,
      indexedAt: document.indexedAt?.toISOString() ?? null,
      // El índice se hizo con otro modelo: conviene reindexar.
      stale:
        document.status === 'PROCESSED' &&
        document.embeddingModel !== indexSignature(this.embeddings.signature),
    };
  }
}
