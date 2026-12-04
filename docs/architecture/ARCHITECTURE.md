# Arquitectura

Monorepo npm con dos aplicaciones y dos paquetes pequeños.

```
apps/api         NestJS 11: API REST, ingesta, recuperación, RAG, análisis
apps/web         Next.js 16 (App Router) + Tailwind 4
packages/config  valores por defecto compartidos
packages/types   tipos compartidos
docker/          Dockerfiles de api y web
```

## Componentes

```mermaid
flowchart LR
  B[Navegador<br/>Next.js] -- "JWT Bearer · NDJSON" --> A[API NestJS]
  A --> P[(PostgreSQL<br/>usuarios, documentos, páginas,<br/>fragmentos, conversaciones, trazas)]
  A --> Q[(Qdrant<br/>vectores con user_id)]
  A --> F[/Disco: PDF originales<br/>storage/&lt;user&gt;/&lt;id&gt;.pdf/]
  A -- "HTTP local" --> O[Ollama<br/>chat + embeddings]
  A -. "OCR local (tesseract.js)" .-> A
```

Todo el tráfico de IA va a `OLLAMA_BASE_URL`. Ollama se queda fuera de Compose para usar la CPU o la GPU del equipo sin duplicar el runtime.

## Módulos de la API

| Módulo | Responsabilidad |
| --- | --- |
| `auth` | Registro, login, sesión por cookies HttpOnly (acceso de 15 min + renovación rotativa guardada como hash), CSRF (origen + doble envío), cierre de sesión, usuario actual |
| `documents` | Subida, duplicados, renombrar, mover, PDF original, páginas, fragmentos, borrado |
| `ingestion` | Cola, parseo por página, OCR, chunking, embeddings, reindexación atómica |
| `retrieval` | Búsqueda híbrida: Qdrant + texto completo de PostgreSQL, fusión RRF |
| `rag` | Contexto, prompt, verificación de citas, defensa contra inyección |
| `conversations` | Historial, streaming NDJSON, cancelación, regenerar |
| `workspaces` | Expedientes |
| `analysis` | Herramientas de análisis con puntos verificados |
| `ai` | Proveedor `ollama` o `mock`, diagnóstico de Ollama |
| `system` | `/health/ready`, diagnóstico completo y cambio del modelo global (solo administrador) |
| `observability`, `audit` | Trazas de latencia por pregunta, registro de acciones |

`AiModule` elige el proveedor con `AI_PROVIDER` (`ollama` o `mock`, este último solo para tests). `RetrievalModule` elige el almacén con `VECTOR_STORE` (`qdrant` o `memory`). El extractor de PDF se inyecta (`PDF_PARSER`) para poder probar la ingesta.

## Flujo de ingesta

```mermaid
sequenceDiagram
  participant U as Usuario
  participant API
  participant Q as Cola (1 a la vez)
  participant PG as PostgreSQL
  participant V as Qdrant
  participant O as Ollama
  U->>API: POST /documents (PDF)
  API->>API: valida firma, tamaño, nombre; SHA-256
  alt mismo contenido ya subido
    API-->>U: documento existente (duplicate: true)
  else nuevo
    API->>PG: documento UPLOADED
    API-->>U: 201
    API->>Q: encola
    Q->>Q: pdfjs: texto por página (+ OCR si hace falta)
    Q->>Q: página impresa, encabezados repetidos, cláusulas
    Q->>O: embeddings por lotes (search_document:)
    Q->>V: sube vectores con IDs nuevos
    Q->>PG: transacción: reemplaza páginas y fragmentos
    Q->>V: borra los vectores viejos
    Q->>PG: PROCESSED
  end
```

Si falla antes de la transacción, el índice anterior queda intacto y utilizable; si no había uno, el documento queda `FAILED` con el motivo.

## Flujo de una pregunta

```mermaid
sequenceDiagram
  participant W as Web
  participant API
  participant V as Qdrant
  participant PG as PostgreSQL
  participant O as Ollama
  W->>API: POST /conversations/:id/messages
  API->>API: valida que los documentos sean del usuario
  par búsqueda híbrida
    API->>O: embedding de la pregunta (search_query:)
    API->>V: top-N semántico (filtro user_id)
  and
    API->>PG: texto completo en español (filtro user_id)
  end
  API->>API: fusión RRF, relee fragmentos desde PostgreSQL
  API->>API: omite oraciones con forma de orden, recorta al presupuesto
  API->>O: prompt con bloques delimitados (streaming)
  O-->>W: tokens de "answer" (borrador)
  API->>API: verifica cada cita textual contra su bloque
  API-->>W: mensaje final: respuesta, citas, avisos, verificación
```

## Decisiones

- **Dos almacenes.** PostgreSQL es la fuente de verdad (texto, páginas, fragmentos); Qdrant solo guarda vectores. Un vector sin fila en PostgreSQL se descarta al recuperar.
- **Búsqueda híbrida con RRF** (k=60). No se mezclan puntajes de escalas distintas, solo rangos. No hay reranking: no se midió y no se agregó.
- **Chunking por cláusula.** Una cláusula nunca se mezcla con la siguiente; las unidades largas se parten por oraciones con solapamiento solo entonces.
- **Encabezado contextual, en dos lugares.** (1) En el prompt, cada bloque lleva el título del documento: sin él, un modelo de 8B no sabía que "PRIMERA: el precio..." pertenecía a una adenda y se abstenía. (2) En el índice, cada fragmento se embebe y se indexa con el nombre del archivo y la apertura del documento (título y partes), guardada en `chunks.context` y **no mostrada ni citada**: sin ella, una pregunta que nombra a una parte no encontraba cláusulas de otras páginas (Recall@5 sobre el corpus: 73 % → 93 %; ver `docs/evaluation/MODEL_BENCHMARK.md`). La receta de indexado figura en la firma del índice: los documentos viejos aparecen como «reindexar».
- **Streaming NDJSON** en lugar de WebSocket: un `POST` normal, se cancela cerrando la conexión.
- **Ingesta en el proceso de la API** con cola de concurrencia 1. Al arrancar retoma los documentos que quedaron a medias. Una cola externa entra cuando haya más de una instancia.
- **Sin LangChain.** El pipeline es corto y cada paso se prueba por separado.
- **Sesión en cookies HttpOnly.** Reemplazó al JWT en `localStorage`. La API entrega el token en el cuerpo solo si el cliente lo pide con `x-auth-mode: bearer` (scripts y evaluación). Detalle y límites en `docs/security/THREAT_MODEL.md`.
- **Fuentes de la web.** Source Sans 3 y Source Serif 4 vía `next/font`: se descargan al compilar y se sirven desde la propia app.

## Visor del PDF original

`apps/web/src/components/workspace/pdf-view.tsx` dibuja la página con pdf.js (canvas más una capa de texto transparente). La cita se ubica buscando su texto normalizado (sin tildes, mayúsculas ni puntuación) en los fragmentos de texto de la página y se pinta con rectángulos calculados desde `Range.getClientRects()`. **No se simula**: si no se encuentra (columnas, tablas, guiones) o la página es una imagen sin texto (escaneo), se muestra la página sin marcar y se explica por qué. El visor y el extractor de la API usan el mismo orden de lectura por columnas (`reading-order.ts`, copia en `apps/web/src/lib/`); si divergieran, la cita no se ubicaría. Búsqueda dentro del PDF, zoom y modo ampliado forman parte del visor.

El worker y los recursos de pdf.js (fuentes estándar, cmaps) se copian a `public/pdfjs/` al compilar (`scripts/copy-pdfjs.mjs`) para servirlos desde el mismo origen.

## Perfiles de configuración

`PROFILE=rapido|equilibrado|precision` aplica valores por defecto (modelo de chat, contexto, fragmentos recuperados, largo de cita); cualquier variable definida en `.env` gana sobre el perfil. Los valores salen de `docs/evaluation/MODEL_BENCHMARK.md`.

## Operación

- **Backup y restauración** verificables con cifrado opcional: `docs/operations/BACKUP_RESTORE.md`. Los vectores son reconstruibles desde los PDF (`POST /documents/reindex-stale?all=true`); mientras tanto la búsqueda textual sigue respondiendo.
- **Modo demostración** (`/demo`): respuestas reales pregrabadas con `scripts/record-demo.mjs`, rotuladas como tales; no ejecuta ninguna IA y no llama a la API.
- **CI** (`.github/workflows/ci.yml`): instalación reproducible, lint, tipos, pruebas unitarias y de scripts, integración con PostgreSQL, navegador, build, validación de Docker Compose y de la imagen, escáner de secretos y auditoría de dependencias. La evaluación con Ollama real es un flujo aparte y manual (`eval-ollama.yml`).

## Configuración

Todo por variables de entorno (`.env.example` las documenta): modelos, dimensiones, contexto, concurrencia, límites, presupuesto de contexto, tiempo máximo y formato de logs.

Si cambia el modelo de embeddings, cada documento guarda la firma con la que se indexó (`modelo|dimensiones|prefijo`). La pantalla de documentos marca los que quedaron obsoletos y permite reindexarlos. Qdrant rechaza una colección de otra dimensión con un mensaje que indica usar otra `QDRANT_COLLECTION`.

## Pantallas

`/workspace` (barra lateral, conversación, visor), `/documents` (biblioteca), `/settings` (diagnóstico), `/login`, `/register`, `/`. `/dashboard` y `/documents/[id]` redirigen al espacio de trabajo.
