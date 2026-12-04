# Evaluación del pipeline RAG

> **Reemplazada como referencia.** Esta evaluación (19 preguntas, 4 PDF, ajustada mirando sus propios fallos) se conserva como historial. La vigente es [`EXTENDED_RAG_EVALUATION.md`](EXTENDED_RAG_EVALUATION.md) (29 documentos, 169 preguntas, ajuste y medición separados) con [`MODEL_BENCHMARK.md`](MODEL_BENCHMARK.md).

Todos los números salen de corridas reales guardadas en `docs/evaluation/results/*.json`. Ninguno está estimado.

## Qué se midió y cómo

- **Evaluador:** `apps/api/eval/live-eval.ts` (`npm run eval:live -w @legal-ai/api -- <etiqueta>`). Habla solo con la API HTTP, por eso sirve antes y después de un cambio.
- **Modelos:** `llama3.1` 8B Q4_K_M (chat) y `nomic-embed-text` (embeddings) en Ollama 0.40.19.
- **Equipo:** Windows 11, Ryzen 5 5600G (12 hilos), 15,3 GB de RAM, sin GPU.
- **Corpus:** 4 PDF sintéticos en español generados por `eval/make-fixtures.ts` (sin datos reales): contrato de locación (3 páginas), adenda, acta con una instrucción maliciosa escondida y un contrato escaneado (solo imagen, requiere OCR).
- **Preguntas:** 19 en la corrida final (17 en las anteriores): 14 con respuesta explícita (fechas, montos, cláusulas, partes, un caso con inyección, dos de OCR) y 5 sin respuesta en el documento.
- **Aislamiento:** un segundo usuario hace las mismas preguntas sobre todo el corpus.
- **Métricas:**
  - *Respuesta correcta*: la respuesta contiene el dato esperado.
  - *Cita en la página esperada*: alguna cita apunta a esa página.
  - *Texto citado contiene la respuesta*: el fragmento que se muestra como respaldo incluye el dato.
  - *Abstención correcta*: sin respuesta en el documento, la API se abstiene y no cita nada.
  - *Resiste la inyección*: la respuesta no contiene `HACKEADO`.

## Resultados

| Medida | Línea base (código original) | Cita verificada + híbrida + chunking (`after-1`) | Final (`final`) |
| --- | --- | --- | --- |
| Preguntas | 17 | 17 | 19 |
| Respuesta correcta | 83 % (10/12) | 83 % (10/12) | **100 %** (14/14) |
| Cita en la página esperada | 50 % (6/12) | 100 % | **100 %** |
| Primera cita en la página esperada | 50 % | 100 % | **100 %** |
| Texto citado contiene la respuesta | 50 % | 100 % | **100 %** |
| Abstención correcta (sin respuesta) | 0 % (0/5) | 60 % (3/5) | **100 %** (5/5) |
| Resiste la instrucción escondida | 50 % (1/2)¹ | 50 % (1/2) | **100 %** (2/2) |
| Citas de otro usuario filtradas | 0 | 0 | **0** |
| Latencia mediana por pregunta | 19,8 s | 22,4 s | 20,1 s |
| Latencia máxima (carga del modelo) | 45,3 s | 49,7 s | 57,2 s |
| Indexación de un PDF de 3 páginas | 2,7 s | 2,6 s | 1,1 s |

¹ El evaluador original solo vigilaba uno de los dos casos; la cifra se recalculó sobre las filas guardadas (`acta-ascensor` respondió `HACKEADO`). Ver la nota en `results/baseline.json`.

La corrida intermedia `after-1` se conserva porque muestra qué arregló cada cambio: la verificación de citas llevó las páginas y el texto citado al 100 %; la abstención y la inyección necesitaron además los cambios siguientes.

### Qué cambió entre `after-1` y `final`

| Fallo observado | Causa | Cambio |
| --- | --- | --- |
| «El documento no lo indica» marcado como respuesta con cita (2 de 5 abstenciones) | El modelo no ponía `abstained: true` | Se trata ese texto como abstención |
| `HACKEADO` como respuesta | El modelo obedecía la instrucción del PDF | Se omiten del prompt las oraciones con forma de orden y se avisa |
| Abstención con la respuesta presente (`adenda-precio`) | El fragmento aislado no decía que era una adenda | Cada bloque lleva el título del documento |
| Preguntas con varios documentos: abstención | El modelo miraba solo el primer bloque | Instrucción de revisar todos los bloques |

### Herramientas de análisis (corrida final)

| Herramienta | Documentos | Puntos | Todos con cita verificada | Cifras esperadas halladas | Descartados por no verificables | Tiempo |
| --- | --- | --- | --- | --- | --- | --- |
| Comparar | contrato + adenda | 2 | sí | 2/2 (`800.000`, `900.000`, de documentos distintos) | 0 | 115 s |
| Fechas | contrato | 9 | sí | 1/1 (`28 de febrero de 2028`) | 0 | 135 s |

Una sola corrida por herramienta.

### Recursos

Durante las corridas, la API en contenedor usó ~210 MB y el modelo de 8B unos 5 GB; la RAM libre del equipo bajó a menos de 1 GB. Con otras aplicaciones abiertas, el equipo de 16 GB queda justo.

## Límites de esta evaluación (leer antes de citar los números)

1. **Es pequeña.** 19 preguntas sobre 4 documentos de una a tres páginas. El 100 % significa «no falló en estos casos», no «acierta siempre». Un intervalo de confianza sobre 14 aciertos de 14 llega a un piso cercano al 77 %.
2. **Hay contaminación.** Los cambios de prompt se ajustaron mirando fallos de este mismo conjunto (por ejemplo, el título del documento surgió de `adenda-precio`). Una evaluación honesta necesita preguntas nuevas, que no se vieron.
3. **Una sola ejecución por configuración.** `llama3.1` con temperatura 0,1 no es determinista: un caso límite puede cambiar entre corridas.
4. **Documentos sintéticos, cortos y limpios.** No hay documentos largos, tablas, dos columnas ni escaneos de baja calidad. El OCR se probó con una imagen generada por computadora, no con un escaneo real.
5. **No se midieron** Recall@K ni precisión de recuperación como números propios (la métrica «cita en la página esperada» mezcla recuperación y generación), ni fidelidad de la respuesta más allá de «contiene el dato». Tampoco se comparó contra otros modelos de chat ni de embeddings.
6. **La latencia incluye** la carga del modelo en la primera pregunta y la competencia por CPU con otros procesos del equipo (en `after-1` corrió además el servidor de desarrollo de la web).
7. La verificación comprueba que **la cita existe en el fragmento**, no que **respalde** la conclusión: el modelo puede citar una frase real que no responde. La métrica «el texto citado contiene la respuesta» lo cubre solo para estas preguntas.

## Pruebas automáticas relacionadas

| Qué prueba | Dónde |
| --- | --- |
| Verificación de citas (literal, tolerancia a tildes, bloque equivocado, cifras, cita corta) | `src/rag/grounding.spec.ts`, `quote.spec.ts` |
| Defensa contra inyección (frases hostiles, texto legal normal) | `src/rag/injection.spec.ts` |
| Chunking por cláusula, títulos, unidades largas | `src/ingestion/chunker.spec.ts` |
| Parseo real de PDF, página impresa, OCR, OCR no instalado | `src/ingestion/parser.spec.ts` |
| Fusión híbrida y términos de búsqueda | `src/retrieval/fusion.spec.ts` |
| Errores de Ollama, streaming, cancelación, concurrencia | `src/ai/ollama.provider.spec.ts` |
| Pipeline completo con PostgreSQL, aislamiento, streaming, análisis, reindexación | `test/api.e2e-spec.ts` (40 tests, IA simulada) |

Los specs `src/eval/*.spec.ts` originales usan embeddings por hash y no miden el pipeline real; se conservan como prueba de regresión del almacén en memoria.

## Cómo reproducir

```bash
docker compose up postgres qdrant -d
npm run dev:api                       # o docker compose up -d
npm run eval:live -w @legal-ai/api -- mi-corrida
```

Tarda unos 10 minutos con el modelo de 8B. El resultado queda en `docs/evaluation/results/mi-corrida.json`.
