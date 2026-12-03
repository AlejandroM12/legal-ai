# IA

Proveedor por defecto: Ollama en el host.

- chat: `llama3.1` (8B, Q4_K_M, unos 5 GB de RAM)
- embeddings: `nomic-embed-text` (768 dimensiones), con prefijos de tarea `search_query:` / `search_document:`

Configurables: `OLLAMA_NUM_CTX` (6144), `CHAT_TEMPERATURE` (0.1), `OLLAMA_TIMEOUT_MS`, `CHAT_CONCURRENCY` (1: una pregunta a la vez para no cargar dos veces el modelo), `OLLAMA_KEEP_ALIVE`. La pantalla de configuración lista los modelos instalados y permite cambiar el de chat en caliente.

`AI_PROVIDER=mock` es un proveedor determinista para tests; no es un modelo. OpenAI y Anthropic no están cableados. Si Ollama falla, la pregunta termina con un mensaje que dice qué revisar y el error queda en la traza; la ingesta reintenta cada lote de embeddings tres veces.

Cada documento guarda la firma de embeddings con la que se indexó (`modelo|dimensiones|prefijo`); si cambia, se marca para reindexar. No se probaron modelos alternativos: ver el roadmap.

Qdrant: cliente 1.20, servidor `v1.19.0` (la versión menor no puede alejarse más de una).
