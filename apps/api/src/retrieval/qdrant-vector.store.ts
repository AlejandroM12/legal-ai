import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { QdrantClient } from '@qdrant/js-client-rest';
import {
  VectorFilter,
  VectorHit,
  VectorPoint,
  VectorStore,
} from './vector-store';

@Injectable()
export class QdrantVectorStore implements VectorStore {
  private readonly client: QdrantClient;
  private readonly collection: string;
  private ready = false;

  constructor(config: ConfigService) {
    const apiKey = config.get<string>('QDRANT_API_KEY');
    this.client = new QdrantClient({
      url: config.get<string>('QDRANT_URL') ?? 'http://localhost:6333',
      ...(apiKey ? { apiKey } : {}),
    });
    this.collection = config.get<string>('QDRANT_COLLECTION') ?? 'legal_chunks';
  }

  async ensureCollection(dimensions: number) {
    if (this.ready) return;
    const collections = await this.client.getCollections();
    const exists = collections.collections.some(
      (collection) => collection.name === this.collection,
    );
    if (!exists) {
      await this.client.createCollection(this.collection, {
        vectors: { size: dimensions, distance: 'Cosine' },
      });
    } else {
      const info = await this.client.getCollection(this.collection);
      const vectors = info.config.params.vectors as
        { size?: number } | undefined;
      if (vectors?.size && vectors.size !== dimensions) {
        throw new Error(
          `La colección "${this.collection}" guarda vectores de ${vectors.size} dimensiones y el modelo de embeddings configurado genera ${dimensions}. Usá otra QDRANT_COLLECTION para el modelo nuevo y reindexá los documentos desde la pantalla de documentos.`,
        );
      }
    }
    this.ready = true;
  }

  async upsert(points: VectorPoint[]) {
    if (points.length === 0) return;
    await this.client.upsert(this.collection, {
      wait: true,
      points: points.map((point) => ({
        id: point.id,
        vector: point.vector,
        payload: point.payload,
      })),
    });
  }

  async search(
    vector: number[],
    filter: VectorFilter,
    limit: number,
    threshold: number,
  ): Promise<VectorHit[]> {
    const must: Array<Record<string, unknown>> = [
      { key: 'user_id', match: { value: filter.userId } },
    ];
    if (filter.documentId) {
      must.push({ key: 'document_id', match: { value: filter.documentId } });
    }
    if (filter.documentIds?.length) {
      must.push({ key: 'document_id', match: { any: filter.documentIds } });
    }
    const results = await this.client.query(this.collection, {
      query: vector,
      limit,
      score_threshold: threshold,
      filter: { must },
      with_payload: true,
    });
    return results.points.map((hit) => {
      const payload = (hit.payload ?? {}) as VectorPoint['payload'];
      return {
        chunkId: payload.chunk_id,
        documentId: payload.document_id,
        page: payload.page,
        text: payload.text,
        score: hit.score,
      };
    });
  }

  async ping() {
    try {
      await this.client.getCollections();
      return true;
    } catch {
      return false;
    }
  }

  async deleteByIds(ids: string[]) {
    if (ids.length === 0) return;
    try {
      await this.client.delete(this.collection, { wait: true, points: ids });
    } catch (error) {
      if ((error as { status?: number }).status === 404) return;
      throw error;
    }
  }

  async deleteByDocument(documentId: string, userId: string) {
    try {
      await this.client.delete(this.collection, {
        wait: true,
        filter: {
          must: [
            { key: 'document_id', match: { value: documentId } },
            { key: 'user_id', match: { value: userId } },
          ],
        },
      });
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (status === 404) return;
      throw error;
    }
  }
}
