# Auditoría final

Fecha: 2026-12-03. Compara el estado inicial (`e53f44c`) con el final. Lo verificado se marca con el comando o la corrida que lo respalda; lo que no se pudo comprobar está al final.

## Estado de verificación (ejecutado al cierre de la segunda etapa, 4 de diciembre de 2026)

Esta tabla reemplaza a la de la primera etapa. Lo anterior a `09103dd` figura en `INITIAL_AUDIT.md`; los hallazgos y cambios de la segunda etapa, en [`SECOND_AUDIT.md`](SECOND_AUDIT.md).

| Comprobación | Resultado |
| --- | --- |
| `npm run lint` (api + web) | sin errores |
| `npm run typecheck` | sin errores |
| `npm test` (unitarias) | 20 suites, **137 tests** pasan |
| `npm run test:scripts` (backup, cifrado, escáner de secretos) | **28 tests** pasan |
| `npm run test:e2e -w @legal-ai/api` (PostgreSQL real, base `legal_ai_test`, IA simulada) | **48 tests** pasan |
| `npm run test:e2e -w @legal-ai/web` (Playwright, IA simulada) | **39 tests** pasan: flujo, visor (tabla, columnas, rotada, numeración, escaneo), sesión, cancelación, demostración, responsive y **accesibilidad axe WCAG A/AA** en tema claro y oscuro |
| `node scripts/secret-scan.mjs` | sin hallazgos (352 archivos versionados) |
| `npm audit --omit=dev` | 0 críticas, **4 altas** (CLI de Prisma; ver `THREAT_MODEL.md`) |
| `docker compose up -d --build` | las 4 imágenes construyen, API sana, migraciones aplicadas, imagen de la API sin datos ni secretos |
| `npm run doctor` | reconoce los perfiles y los modelos |
| Backup y restauración real | ver `docs/operations/BACKUP_RESTORE.md` (12 hashes, 9 tablas, 96 vectores, API restaurada con cita) |
| Recorrido completo con Ollama real (capturas y video) | ver `docs/screenshots/tour-*.png` y `docs/screenshots/videos/` |
| Evaluación real | ver `docs/evaluation/EXTENDED_RAG_EVALUATION.md` y `MODEL_BENCHMARK.md` |

**No ejecutado:** el workflow de GitHub Actions (no se hizo `push`); Linux y macOS; lector de pantalla real; documentos de cientos de páginas.

## Antes y después

| Área | Inicial | Final |
| --- | --- | --- |
| Cita en la página correcta | 50 % | 100 % (19 preguntas) |
| Abstención ante preguntas sin respuesta | 0 de 5 | 5 de 5 |
| Instrucción escondida en un PDF | respondió «HACKEADO» | resistida, con aviso |
| Verificación de citas | solo el número de bloque | la frase debe existir en el fragmento |
| Recuperación | solo semántica | híbrida (semántica + texto completo en español) |
| Chunking | ventana fija de 1200 caracteres | por cláusula y artículo |
| Reindexación | borraba antes de reconstruir | atómica: conserva el índice si falla |
| Visor de PDF / navegar a la cita | no existía | visor con cita resaltada |
| Conversaciones, expedientes, streaming | no existían | implementados y probados |
| Herramientas de análisis | agente sin citas | 8 herramientas con puntos verificados |
| Vulnerabilidades críticas (`npm audit`, producción) | 1 crítica, 11 altas | 0 críticas; quedan 5 altas y 1 moderada, todas de Prisma 7 (cambio mayor) y `undici`/Qdrant (ver seguridad) |
| Docker | la API no arrancaba; imagen con los PDF subidos | funciona; `.dockerignore`; puertos en localhost |
| Tests | 18 (IA simulada) | 78 + 40 + 15, más evaluación real |
| Lint | rojo (web con 5.618 problemas por un directorio; API con 4 archivos) | verde |

## Problemas encontrados

Detalle y evidencia en `INITIAL_AUDIT.md` (más su Addendum). Los de mayor impacto: citas no verificables, alucinación con apariencia de respaldo, inyección de instrucciones funcionando, imagen Docker inutilizable y copia de datos privados a la imagen, OCR con descarga oculta, dependencia crítica de Next.js y `pdfjs-dist` vulnerable, migración documentada que no funcionaba.

## Mejoras implementadas

**Corrección y seguridad.** Next 16.5.0 y pdfjs-dist 6.5 (vulnerabilidades críticas/altas); `db:migrate` lee el `.env` de la raíz; límite de subida unificado; `Cache-Control`, `nosniff`, CSP; duplicados por SHA-256; `.dockerignore`; puertos en `127.0.0.1`; OCR sin CDN; límite de intentos con apagado solo en `NODE_ENV=test`.

**RAG y citas.** Parser que conserva líneas, página impresa y quita encabezados repetidos; chunker por cláusulas; embeddings con prefijos de tarea y lotes con reintento; búsqueda híbrida con RRF; contexto con título del documento; verificación de citas y de cifras; abstención; omisión de oraciones con forma de orden; historial en consultas de seguimiento; reindexación atómica con cola y progreso; firma de embeddings y aviso de reindexar.

**Producto.** Espacio de trabajo de tres paneles; expedientes; conversaciones con streaming NDJSON, cancelación, regenerar, copiar; visor con cita resaltada; biblioteca; análisis con exportación; configuración con diagnóstico de Ollama y selector de modelo; tema claro/oscuro; identidad y favicon propios; metadatos.

**Operación.** `npm run doctor` (solo lee), `/health/ready`, logs JSON opcionales, Compose con migraciones y healthcheck, CI con integración y auditoría de dependencias críticas.

## Decisiones técnicas

Resumidas en `docs/architecture/ARCHITECTURE.md` y `docs/decisions.md`. Las que más pesaron: (1) la cita se verifica en el servidor, no se confía en el modelo; (2) PostgreSQL ya estaba en el stack, así que el texto completo no suma servicios; (3) no se agregó reranking ni se cambió de modelo porque no hay evidencia medida a favor; (4) streaming por `POST` NDJSON en vez de WebSocket; (5) el parser se inyecta porque pdfjs 6 es solo ESM y Jest no lo carga.

## Rendimiento (equipo de referencia, sin GPU)

Pregunta: mediana 20 s, máxima 57 s con carga del modelo. Análisis: 115 a 135 s. Indexación: ~1 s por PDF corto; el OCR de una página, algo más. API en contenedor ~210 MB; el modelo, ~5 GB. Una pregunta a la vez (`CHAT_CONCURRENCY=1`). No se midió Recall@K aislado, consumo de CPU, ni PDF largos.

## Limitaciones pendientes

1. Evaluación pequeña, sintética y ajustada sobre sus propios fallos (ver sus límites). Es una red de seguridad contra regresiones, no una garantía de calidad.
2. No se probaron modelos alternativos de chat ni de embeddings; la configuración es la que ya traía el proyecto, con prefijos de tarea.
3. La defensa contra inyección es heurística.
4. *(Resuelto en la segunda etapa: el visor marca la cita sobre el PDF original o explica por qué no puede.)*
5. Tablas y dos columnas sin tratamiento específico; PDF largos sin medir.
6. *(Parcialmente resuelto: hay backups verificados y la sesión va en cookies HttpOnly. Siguen sin cifrado en reposo ni TLS.)*
7. Prisma sigue en la versión 6 y `npm audit` mantiene avisos (ver `SECURITY_REVIEW.md`).
8. El OCR se probó con una imagen sintética, no con un escaneo real.
9. La CSP se probó en desarrollo y en el contenedor de producción solo a nivel de arranque y capturas, no con un auditor de CSP.
10. El formato del título de cláusula está pensado para documentos argentinos y contratos comunes; otros formatos caen en párrafos.

## No se pudo comprobar

- Rendimiento con documentos de cientos de páginas y OCR masivo.
- Linux y macOS (solo se corrió en Windows 11; las instrucciones para esos sistemas son de lectura).
- El CI en GitHub Actions: el workflow se actualizó pero no se ejecutó (no se hizo push).
- Accesibilidad con un lector de pantalla real y auditoría automatizada (se usó revisión manual, etiquetas ARIA y pruebas de teclado).
- Lighthouse y rendimiento de la web.
- Restauración de un backup (no existe).

## Archivos principales

API: `src/rag/*` (grounding, quote, injection, prompt, rag.service), `src/retrieval/*` (fusion, postgres-lexical.index), `src/ingestion/*` (parser, chunker, ocr, ingestion.service), `src/conversations/*`, `src/workspaces/*`, `src/analysis/*`, `src/system/*`, `src/ai/*`, `prisma/migrations/20261203120000_hybrid_search_workspaces`, `test/api.e2e-spec.ts`, `eval/live-eval.ts`, `eval/make-fixtures.ts`. Web: `src/components/workspace/*`, `src/app/(workspace)/*`, `src/app/globals.css`, `e2e/*`. Raíz: `docker-compose.yml`, `docker/*`, `.dockerignore`, `.env.example`, `scripts/doctor.mjs`, `.github/workflows/ci.yml`.

## Recomendaciones para una versión comercial

Ver `docs/ROADMAP.md`. Las tres primeras: un corpus de evaluación mayor con preguntas que no se hayan visto, cookie HttpOnly con TLS y organizaciones/roles, y normativa oficial como fuente aparte con citas verificables.

## Archivos locales que no se tocaron

`apps/api/reprocess-document.ts`, `docs/interview.md` y `pnpm-lock.yaml` quedaron sin versionar tal como estaban. `docs/interview.md` describe el diseño anterior (chunks fijos, sin streaming) y conviene actualizarlo; `reprocess-document.ts` embebe sin los prefijos de tarea y con credenciales de desarrollo, así que reindexa distinto del servidor.
