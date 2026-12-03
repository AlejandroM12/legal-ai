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
| `auth` | Registro, login, JWT, usuario actual |
| `documents` | Subida, duplicados, renombrar, mover, PDF original, páginas, fragmentos, borrado |
| `ingestion` | Cola, parseo por página, OCR, chunking, embeddings, reindexación atómica |
| `retrieval` | Búsqueda híbrida: Qdrant + texto completo de PostgreSQL, fusión RRF |
| `rag` | Contexto, prompt, verificación de citas, defensa contra inyección |
| `conversations` | Historial, streaming NDJSON, cancelación, regenerar |
| `workspaces` | Expedientes |
| `analysis` | Herramientas de análisis con puntos verificados |
| `ai` | Proveedor `ollama` o `mock`, diagnóstico de Ollama |
| `system` | `/health/ready` y diagnóstico completo |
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
- **Encabezado contextual.** Cada bloque lleva el título del documento: sin él, un modelo de 8B no sabía que "PRIMERA: el precio..." pertenecía a una adenda y se abstenía (medido, ver `docs/evaluation/RAG_EVALUATION.md`).
- **Streaming NDJSON** en lugar de WebSocket: un `POST` normal, se cancela cerrando la conexión.
- **Ingesta en el proceso de la API** con cola de concurrencia 1. Al arrancar retoma los documentos que quedaron a medias. Una cola externa entra cuando haya más de una instancia.
- **Sin LangChain.** El pipeline es corto y cada paso se prueba por separado.
- **JWT en `localStorage`.** Decisión previa para uso local; mitigado con CSP y sin HTML inyectado. Para un despliegue público corresponde cookie HttpOnly.
- **Fuentes de la web.** Source Sans 3 y Source Serif 4 vía `next/font`: se descargan al compilar y se sirven desde la propia app.

## Configuración

Todo por variables de entorno (`.env.example` las documenta): modelos, dimensiones, contexto, concurrencia, límites, presupuesto de contexto, tiempo máximo y formato de logs.

Si cambia el modelo de embeddings, cada documento guarda la firma con la que se indexó (`modelo|dimensiones|prefijo`). La pantalla de documentos marca los que quedaron obsoletos y permite reindexarlos. Qdrant rechaza una colección de otra dimensión con un mensaje que indica usar otra `QDRANT_COLLECTION`.

## Pantallas

`/workspace` (barra lateral, conversación, visor), `/documents` (biblioteca), `/settings` (diagnóstico), `/login`, `/register`, `/`. `/dashboard` y `/documents/[id]` redirigen al espacio de trabajo.
