-- Contexto del documento (título y partes) que se indexa junto con cada fragmento.
-- Permite que una pregunta que nombra a una parte encuentre cláusulas de otras páginas.
ALTER TABLE "chunks" ADD COLUMN "context" text;

-- La columna generada incluye ahora el contexto. Es un dato derivado: se recalcula sola.
DROP INDEX IF EXISTS "chunks_search_idx";
ALTER TABLE "chunks" DROP COLUMN "search";
ALTER TABLE "chunks" ADD COLUMN "search" tsvector
  GENERATED ALWAYS AS (to_tsvector('spanish', immutable_unaccent(coalesce("context", '') || ' ' || coalesce("heading", '') || ' ' || "text"))) STORED;
CREATE INDEX "chunks_search_idx" ON "chunks" USING GIN ("search");
