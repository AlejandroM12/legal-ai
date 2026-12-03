# RAG

1. La pregunta se embebe (`search_query:`) y se busca en Qdrant, filtrando por `user_id` y por los documentos del alcance.
2. En paralelo, búsqueda de texto completo en PostgreSQL (diccionario `spanish`, sin tildes), también filtrada por usuario.
3. Los dos rankings se fusionan con Reciprocal Rank Fusion y los fragmentos se releen desde PostgreSQL (un vector sin fila se descarta).
4. Se omiten del prompt las oraciones que parecen órdenes dirigidas a la IA y se recorta al presupuesto de contexto.
5. Cada bloque va entre `BEGIN`/`END` con un marcador aleatorio, con archivo, título del documento, página y título de cláusula.
6. El modelo responde JSON con `answer` y `evidence` (bloque + cita copiada literal).
7. La API acepta una cita solo si su frase aparece en el bloque indicado y contrasta las cifras de la respuesta con las citas. Sin cita verificada, abstención.

Las primeras páginas entran solo cuando preguntan de qué trata el documento.

Chunking: por cláusula o artículo; una cláusula no se mezcla con otra. Ver `apps/api/src/ingestion/chunker.ts`.

Latencia y calidad medidas: [`evaluation/RAG_EVALUATION.md`](evaluation/RAG_EVALUATION.md). Costo de API en local: cero; cada traza guarda `promptTokens` y `completionTokens`.
