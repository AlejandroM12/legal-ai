import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { lexicalTerms } from './fusion';
import { LexicalIndex } from './lexical-index';
import { VectorFilter, VectorHit } from './vector-store';

interface Row {
  id: string;
  document_id: string;
  page: number;
  text: string;
}

/**
 * Texto completo de PostgreSQL con el diccionario `spanish` y sin tildes
 * (ver la migración `hybrid_search`). Siempre filtra por `user_id`.
 */
@Injectable()
export class PostgresLexicalIndex implements LexicalIndex {
  constructor(private readonly prisma: PrismaService) {}

  async search(
    query: string,
    filter: VectorFilter,
    limit: number,
  ): Promise<VectorHit[]> {
    const terms = lexicalTerms(query);
    if (terms.length === 0) return [];
    const tsquery = terms
      .map((term) => `'${term.replace(/'/g, '')}'`)
      .join(' | ');
    const scope: Prisma.Sql[] = [Prisma.sql`c.user_id = ${filter.userId}`];
    if (filter.documentId) {
      scope.push(Prisma.sql`c.document_id = ${filter.documentId}`);
    }
    if (filter.documentIds?.length) {
      scope.push(
        Prisma.sql`c.document_id IN (${Prisma.join(filter.documentIds)})`,
      );
    }
    const rows = await this.prisma.$queryRaw<Row[]>(Prisma.sql`
      SELECT c.id, c.document_id, c.page, c.text
      FROM chunks c, to_tsquery('spanish', immutable_unaccent(${tsquery})) q
      WHERE c.search @@ q AND ${Prisma.join(scope, ' AND ')}
      ORDER BY ts_rank_cd(c.search, q) DESC
      LIMIT ${limit}`);
    return rows.map((row) => ({
      chunkId: row.id,
      documentId: row.document_id,
      page: row.page,
      text: row.text,
      score: 0,
      sources: ['lexical' as const],
    }));
  }
}
