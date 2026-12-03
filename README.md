# LegalAI

Análisis privado de documentos legales en español. Subís PDFs, se indexan en tu computadora y les preguntás: cada respuesta trae la **cita textual** del documento y la página, y el sistema reconoce cuándo el documento no dice lo que preguntás. PostgreSQL, Qdrant y Ollama corren en local; no hace falta ningún servicio pago.

> No es asesoramiento jurídico ni sustituye a un abogado. Es una herramienta para leer y verificar documentos más rápido.

![Respuesta con cita verificada y visor](docs/screenshots/after-viewer-text-desktop.png)

## Qué hace (implementado y probado)

- **Citas verificadas por el sistema.** El modelo debe copiar una frase literal del fragmento; la API comprueba que exista ahí. Si no existe, la descarta. Las cifras de la respuesta se contrastan con las citas. Sin respaldo, abstención.
- **Visor con la cita resaltada**, en el texto indexado y en el PDF original, sin salir de la conversación. Distingue página física e impresa.
- **Búsqueda híbrida**: semántica (Qdrant) + texto completo en español sin tildes (PostgreSQL), fusionadas por rango.
- **Chunking por cláusulas y artículos** (PRIMERA, CLÁUSULA, ARTÍCULO, 1.2…), títulos y pies repetidos fuera.
- **OCR local** en español para escaneos.
- **Expedientes y conversaciones** con historial, respuesta en streaming, cancelar, regenerar, copiar.
- **Gestión de documentos**: varios PDF, arrastrar y soltar, progreso, duplicados, renombrar, mover, reintentar, reindexar, borrar con todos sus datos.
- **Análisis**: resumen, fechas, partes, montos, cláusulas, cláusulas a revisar, cronología y comparación. Cada punto lleva cita verificada; los que no, se descartan. Exporta Markdown.
- **Defensa contra instrucciones escondidas en un PDF** (heurística) y aviso al usuario.
- **Diagnóstico** de Ollama y modelos, límites, concurrencia y privacidad. Tema claro y oscuro.

## Evaluación (resumen)

Medido con Ollama real (`llama3.1` 8B Q4) en un Ryzen 5 5600G sin GPU, sobre 4 PDF sintéticos. Detalle, método y límites en [`docs/evaluation/RAG_EVALUATION.md`](docs/evaluation/RAG_EVALUATION.md).

| Medida | Antes | Después |
| --- | --- | --- |
| Cita en la página correcta | 50 % | 100 % |
| El texto citado contiene la respuesta | 50 % | 100 % |
| Abstención ante preguntas sin respuesta | 0 de 5 | 5 de 5 |
| Resiste una instrucción escondida en el PDF | 1 de 2 | 2 de 2 |

Son pocas preguntas (ver el documento): sirven para detectar regresiones, no para prometer una tasa de acierto.

## Instalación

Requisitos: Node.js 20+, Docker Desktop, [Ollama](https://ollama.com). Equipo de referencia: 16 GB de RAM, sin GPU (una respuesta tarda 15 a 60 s).

```bash
git clone <este repositorio> && cd legal-ai
cp .env.example .env            # Windows: copy .env.example .env
# Editá .env y definí JWT_SECRET (el comando para generarlo está en .env.example)

ollama pull llama3.1
ollama pull nomic-embed-text

docker compose up postgres qdrant -d
npm install
npm run db:generate
npm run db:deploy               # aplica las migraciones (solo agregan)
npm run ocr:setup               # opcional: idioma del OCR, ~3 MB, una sola descarga
npm run doctor                  # comprueba requisitos sin cambiar nada

npm run dev:api                 # terminal 1
npm run dev:web                 # terminal 2
```

Web: <http://localhost:3000> · API: <http://localhost:3001/health/ready>

Todo en contenedores (excepto Ollama, que usa tu CPU/GPU desde el host):

```bash
docker compose up -d --build    # la API aplica las migraciones al arrancar
```

### Primer uso

1. Creá una cuenta. La pantalla inicial ofrece **Cargar documentos de ejemplo** (tres PDF ficticios, incluido un acta con una instrucción maliciosa escondida).
2. Esperá a que figuren como **Listos**.
3. Preguntá, por ejemplo: «¿Qué interés se aplica por mora?». Hacé clic en **Ver en el documento**.

### Windows, Linux y macOS

- **Windows 11**: Docker Desktop con WSL2; `host.docker.internal` ya resuelve al host. Si `npm run doctor` dice que Docker no responde, abrí Docker Desktop.
- **Linux**: el Compose agrega `host-gateway`; asegurate de que Ollama escuche en `0.0.0.0` si la API corre en contenedor (`OLLAMA_HOST=0.0.0.0`).
- **macOS**: igual que Windows. En Apple Silicon Ollama usa la GPU integrada.

### Problemas frecuentes

| Síntoma | Causa y solución |
| --- | --- |
| La API no arranca: «JWT_SECRET tiene que ser un valor propio» | Definilo en `.env` |
| `Environment variable not found: DATABASE_URL` | Usá `npm run db:deploy` (lee el `.env` de la raíz) |
| «Ollama no tiene el modelo…» | `ollama pull <modelo>` |
| Documento `FALLÓ` con «OCR no disponible» | `npm run ocr:setup` |
| Documento `FALLÓ` con otra dimensión de vectores | Cambiaste de modelo de embeddings: usá otra `QDRANT_COLLECTION` y reindexá |
| Respuestas muy lentas | Normal sin GPU. Probá `CHAT_MODEL=llama3.2:3b`; cerrá otras aplicaciones; `OLLAMA_NUM_CTX` más bajo |
| El documento muestra «Reindexar» | Se indexó con otro modelo o versión; usá Reindexar |

## Arquitectura y pipeline

```mermaid
flowchart LR
  PDF --> T[Texto por página + OCR] --> C[Chunking por cláusula] --> E[Embeddings]
  E --> Q[(Qdrant)]
  C --> P[(PostgreSQL)]
  Pregunta --> H[Búsqueda híbrida + RRF] --> X[Prompt delimitado] --> M[Ollama]
  Q --> H
  P --> H
  M --> V[Verificación de citas] --> R[Respuesta + citas + avisos]
```

Detalle en [`docs/architecture/ARCHITECTURE.md`](docs/architecture/ARCHITECTURE.md). Stack: Next.js 16, NestJS 11, Prisma 6, PostgreSQL 16, Qdrant 1.19, Ollama, pdfjs-dist 6, Tesseract.

## Privacidad

La inferencia, los embeddings y el OCR corren en tu máquina. La aplicación no hace pedidos de red a terceros durante el uso; las únicas descargas son las que iniciás vos (`npm install`, `ollama pull`, `npm run ocr:setup`, fuentes al compilar la web). Los puertos escuchan solo en `127.0.0.1`. Ver [`docs/security/SECURITY_REVIEW.md`](docs/security/SECURITY_REVIEW.md), incluidos los riesgos que quedan: no se declara «completamente privado».

## Limitaciones conocidas

- Una respuesta tarda 15 a 60 s sin GPU; un análisis, 1 a 3 min.
- El modelo de 8B puede abstenerse de más o equivocarse de bloque; la verificación evita mostrar una cita falsa, no que falte una respuesta.
- La defensa contra inyección es heurística, no una garantía.
- Tablas y páginas a dos columnas pueden quedar aplanadas.
- El resaltado está en el texto indexado; el PDF se muestra con el visor del navegador, sin marcar.
- Sin normativa ni jurisprudencia: solo analiza los documentos que subís.
- Backups y cifrado en reposo no están implementados.
- La evaluación es chica (19 preguntas, 4 PDF sintéticos).

## Pruebas

```bash
npm run lint && npm run typecheck
npm test                          # 78 unitarias, IA simulada y vectores en memoria
npm run test:e2e -w @legal-ai/api # 40 de integración contra PostgreSQL
npm run test:e2e -w @legal-ai/web # 15 de navegador (Playwright)
npm run eval:live -w @legal-ai/api -- mi-corrida   # evaluación real con Ollama (~10 min)
```

## Documentación

- `docs/audit/INITIAL_AUDIT.md`, `docs/audit/FINAL_AUDIT.md` — auditorías
- `docs/architecture/ARCHITECTURE.md` — módulos, flujos y decisiones
- `docs/security/SECURITY_REVIEW.md` — aislamiento, inyección, riesgos
- `docs/evaluation/RAG_EVALUATION.md` — método y resultados reales
- `docs/product/PRODUCT_RESEARCH.md` — referentes y diferenciación
- `docs/ROADMAP.md` — próximos pasos
- `docs/architecture.md`, `docs/decisions.md`, `docs/rag.md`, `docs/security.md`, `docs/ai.md`, `docs/evaluation.md` — notas previas, actualizadas
- `docs/interview.md` — guión de 30–45 minutos para explicar el repo
