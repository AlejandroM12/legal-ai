# Arquitectura

La versión vigente está en [`architecture/ARCHITECTURE.md`](architecture/ARCHITECTURE.md) (módulos, diagramas de ingesta y de pregunta, decisiones).

Resumen: Next.js llama a una API NestJS con un JWT Bearer. PostgreSQL guarda usuarios, documentos, páginas, fragmentos, conversaciones y trazas; Qdrant guarda los vectores con `user_id`; los PDF quedan en disco; Ollama (en el host) genera embeddings y respuestas.
