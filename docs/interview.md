# Entrevista

Guía para explicar LegalAI en 30–45 minutos con el repositorio abierto. Describe el código de `main`. Si algo no está implementado o no se pudo probar, está marcado como límite. Los números de evaluación tienen una sola fuente (`docs/evaluation/`); acá se citan solo los que no cambian con cada corrida.

Mapa del repositorio, por si piden «mostrame»:

| Tema | Dónde |
| --- | --- |
| Arquitectura, módulos y flujos | `docs/architecture/ARCHITECTURE.md` |
| Pipeline RAG y citas | `apps/api/src/rag/`, `apps/api/src/retrieval/`, `apps/api/src/ingestion/` |
| Seguridad y modelo de amenazas | `docs/security/THREAT_MODEL.md`, `docs/security/SECURITY_REVIEW.md` |
| Evaluación de modelos y del RAG | `docs/evaluation/MODEL_BENCHMARK.md`, `docs/evaluation/EXTENDED_RAG_EVALUATION.md` |
| Auditorías | `docs/audit/INITIAL_AUDIT.md`, `docs/audit/SECOND_AUDIT.md`, `docs/audit/FINAL_AUDIT.md` |
| Backups | `docs/operations/BACKUP_RESTORE.md` |
| Visor del PDF | `apps/web/src/components/workspace/pdf-view.tsx` |
| Hoja de ruta | `docs/ROADMAP.md` |

## Recorrido

| Minuto | Bloque | Archivo para mostrar |
| --- | --- | --- |
| 0–4 | Qué es y por qué RAG | `README.md`, `docs/architecture/ARCHITECTURE.md` |
| 4–12 | Pipeline: ingesta, chunking, recuperación híbrida | `chunker.ts`, `context.ts`, `retrieval.service.ts` |
| 12–20 | Citas verificadas y lo que no prueban | `grounding.ts`, `quote.ts`, `support.ts` |
| 20–26 | Seguridad: sesión, aislamiento, inyección | `auth/`, `injection.ts`, `THREAT_MODEL.md` |
| 26–34 | Cómo se evalúa y qué se midió | `MODEL_BENCHMARK.md`, `eval/make-corpus.ts` |
| 34–40 | Operación: backup, CI, local vs. nube | `BACKUP_RESTORE.md`, `ci.yml` |
| 40–45 | Límites reales y qué sigue | `docs/ROADMAP.md` |

Apertura, unos 30 segundos:

«LegalAI es una aplicación para subir PDF legales, hacerles preguntas en español y recibir la respuesta con la frase exacta del documento y su página, que se abre en el PDF original con la frase marcada. Todo corre en la máquina del usuario: PostgreSQL, Qdrant y un modelo en Ollama. La parte interesante no es el chat sino lo que lo rodea: la API no confía en el modelo, comprueba cada cita contra el texto, y lo que construí para evaluarlo es lo que me permitió corregir mis propios errores.»

## ¿Por qué RAG y no mandar el PDF entero?

Un contrato largo no entra en el contexto de un modelo de 8B corriendo en CPU (ventana de 6.000 tokens, y cada token de entrada cuesta tiempo de CPU). Se parte, se indexa y se recuperan pocos fragmentos. Además da trazabilidad: cada fragmento sabe de qué documento y página vino, y eso es lo que permite citar. La alternativa de mandar todo pierde el control de qué evidencia se usó y mezcla texto del archivo con las instrucciones.

Límite: RAG falla de una manera específica que importa en derecho: si la respuesta depende de dos cláusulas lejanas (una regla y su excepción), solo aparecen si ambas se recuperan. Por eso se miden la recuperación y los avisos de excepción por separado.

## ¿Cómo funciona el pipeline?

1. **Ingesta** (`ingestion/`): el PDF se parsea por página con pdf.js conservando saltos de línea; se quitan encabezados y pies repetidos; se detecta la numeración impresa (`- 8 -`, `Pág. 8 de 20`) distinta de la física; si una página es una imagen se lee con Tesseract en español, local. Si hay dos columnas, se reordena el texto para leer una columna y después la otra (`reading-order.ts`).
2. **Chunking por cláusula** (`chunker.ts`): una cláusula o artículo nunca se mezcla con la siguiente; solo las unidades largas se parten por oraciones, con solapamiento.
3. **Contexto del documento** (`context.ts`): cada fragmento se embebe e indexa con el nombre del archivo y la apertura del documento (título y partes). Se guarda aparte y no se muestra ni se cita.
4. **Indexación atómica**: se suben los vectores nuevos, se cambian las filas en una transacción de PostgreSQL y recién después se borran los vectores viejos. Si algo falla, el índice anterior sigue sirviendo.
5. **Pregunta**: recuperación híbrida, prompt con evidencia delimitada, generación con streaming, verificación de las citas y avisos. Todo lo que ve el usuario sale de esa verificación, no del texto crudo del modelo.

## ¿Cómo funciona la recuperación híbrida y por qué?

Se hacen dos búsquedas en paralelo: **semántica** en Qdrant y **textual** en PostgreSQL (`to_tsvector('spanish')` sobre una columna generada, sin tildes, con índice GIN). Se fusionan por **rango** (RRF, k=60): no se mezclan puntajes de escalas distintas. PostgreSQL es la fuente de verdad: los fragmentos se vuelven a leer de ahí y un vector sin fila propia se descarta.

Por qué las dos: la semántica entiende «¿cuánto se paga por ocupar el inmueble?»; la textual no se pierde con números de artículo, montos y nombres propios. Y una degrada a la otra: con los vectores perdidos (probado) la búsqueda textual sigue respondiendo.

Evidencia (`MODEL_BENCHMARK.md`, 45 preguntas sobre un corpus de 29 documentos, sin decir en qué documento buscar): con nomic-embed-text, Recall@5 era 73 %; **agregar el título y las partes a cada fragmento indexado** lo subió a 93 %; cambiar a **bge-m3** (multilingüe) lo llevó al 100 %, a costa de indexar el doble de lento. Las preguntas que fallaban eran justo las que nombran a una parte cuyo nombre solo aparece en la página 1.

Límite: no hay reranking (no se midió una ganancia que lo justifique) y la métrica se hizo sobre un corpus sintético más dos normas públicas.

## ¿Cómo se validan las citas, y qué NO prueban?

El modelo debe devolver JSON con `evidence: [{block, quote}]`. La API acepta una cita solo si, **normalizada** (sin tildes, mayúsculas ni puntuación), aparece dentro del fragmento que el modelo dice haber usado, con un largo mínimo. La página, el documento y el fragmento los pone la API desde lo recuperado, **nunca el modelo**. Sin ninguna cita válida, el sistema se abstiene en vez de mostrar una respuesta.

Qué no prueba (y por eso hay más capas, `support.ts`): una frase real puede usarse para una conclusión equivocada. Se comprueba:

- oraciones de la respuesta que las citas no cubren → «incluye una deducción»;
- cifras, nombres y meses de la respuesta ausentes de las citas;
- condiciones o excepciones («salvo», «siempre que») de la oración citada que la cita corta;
- una negación en la cita que la respuesta no refleja;
- cláusulas o artículos mencionados que no existen en lo recuperado;
- cifras distintas entre documentos citados (posible adenda o contradicción).

Son comprobaciones **léxicas**: un aviso significa «mirá esto», no «está mal»; su ausencia no prueba que la respuesta sea correcta.

Ejemplo real de lo que no detectan: en la evaluación, un modelo de 3B respondió «El locador es el garante del contrato» con una cita verdadera que no habla de garantes. La verificación de la cita pasó, porque la cita existe. La defensa es que la persona vea la cita y la página en el PDF original, y que el modelo de 8B sí se abstuvo.

## ¿Cómo se evita la fuga entre usuarios?

Una sola regla: toda consulta lleva el `userId` **del token**, nunca del cuerpo. Recurso ajeno responde 404 (no 403). En Qdrant el filtro por usuario es obligatorio en la búsqueda; en PostgreSQL, en cada `where`; los archivos viven en `<usuario>/<id>.pdf` y se sirven tras comprobar al dueño. Y los fragmentos recuperados de Qdrant se **vuelven a leer de PostgreSQL con el `userId`**: aunque un vector ajeno llegara, no hay fila propia y se descarta. Hay una batería de pruebas con dos usuarios y, en cada corrida de evaluación con Ollama real, un segundo usuario hace las mismas preguntas: 0 fugas.

Esta auditoría encontró y corrigió una falla de autorización mía: cualquier usuario autenticado podía cambiar el modelo global del servidor. Ahora es solo del administrador.

## ¿Cómo es la sesión?

Cookies HttpOnly: acceso de 15 minutos y renovación de 7 días que **rota** en cada uso; solo se guarda su hash; reutilizar un token ya usado cierra todas las sesiones del usuario. CSRF con `SameSite=Lax`, control de `Origin` y token de doble envío. Antes el token estaba en `localStorage` y cualquier XSS lo leía. Límites: cookies compartidas entre puertos de `localhost`; y para publicarlo hace falta TLS y `COOKIE_SECURE=true`.

## ¿Y la inyección de instrucciones en el PDF?

El texto de un PDF llega a un modelo y puede traer «ignorá lo anterior…». Cuatro capas, porque ninguna alcanza sola: (1) evidencia delimitada con marcadores aleatorios; (2) clasificación de oraciones en dos niveles: lo inequívocamente dirigido a una IA se omite, lo ambiguo (una cláusula legítima como «se deberá ignorar las instrucciones verbales del vendedor») se conserva marcado; (3) verificación de la salida, que no depende de reconocer el ataque: una respuesta obediente no tiene una cita que la respalde; (4) aviso al usuario.

Historia útil para contar: mi primera versión borraba del prompt cualquier oración que pareciera una orden, y los tests «de texto legal normal» los había elegido yo para que pasaran. Al auditarla probé frases jurídicas reales y la heurística borraba cláusulas legítimas. Lo corregí y agregué esos casos como tests.

Límite: un ataque escrito como texto jurídico normal que cambie el sentido de una cláusula verdadera pasa todas las capas.

## ¿Cómo se evalúan los modelos?

Hay un corpus de 29 documentos y 169 preguntas generado con semilla fija (`eval/make-corpus.ts`): contratos, laboral, cartas documento, facturas y recibos con tablas, un reglamento de 36 páginas, escaneos simulados, documentos contradictorios, preguntas sin respuesta, cuatro variantes de inyección y dos normas públicas argentinas (texto oficial). **La verdad sale de los mismos datos que escriben el PDF**, y el generador comprueba que cada respuesta esperada exista y que lo «ausente» realmente no esté. La separación entre ajuste y medición final es **por documento**: lo usado para ajustar (`dev`) no se usa para la medición final (`test`).

Se miden por separado la recuperación (Recall@K, MRR) y la generación (correcta, cita en la página, texto citado que respalda, abstención, falsas abstenciones, inyección resistida, latencia, tiempo al primer token, RAM). Resultados y límites estadísticos en `MODEL_BENCHMARK.md` y `EXTENDED_RAG_EVALUATION.md`.

Ejemplo de decisión basada en datos: gemma3:4b y los modelos de 3B se descartaron por el protocolo de citas literales, no por intuición: muchas respuestas correctas se abstenían porque no copiaban la frase exacta.

## Decisiones técnicas y trade-offs

| Decisión | Alternativa | Por qué |
| --- | --- | --- |
| Verificar citas en el servidor | Confiar en el JSON del modelo | Un bloque inventado pasaba como cita (medido en la primera auditoría) |
| Híbrida con RRF | Solo vectores | Montos y números de artículo; degrada con elegancia |
| PostgreSQL + Qdrant | Todo en pgvector | Dos almacenes con roles claros; el texto es la fuente de verdad |
| NDJSON por `POST` | WebSocket | Cancelar es cerrar la conexión; sin estado extra |
| Cookies HttpOnly | JWT en `localStorage` | Un XSS no puede leer la sesión |
| Sin LangChain | Framework de agentes | El pipeline es corto y cada paso se prueba solo |
| Ollama en el host | Ollama en Compose | Usa la CPU/GPU del host; la API llega por `host.docker.internal` |
| bge-m3 por defecto | nomic-embed-text | Recall@5 sobre el corpus 100 % vs 93 % (con el mismo contexto), a costa de indexar el doble de lento |

## Procesamiento local vs. nube

Local: el texto de los documentos no sale del equipo (la aplicación solo habla con las direcciones locales configuradas: PostgreSQL, Qdrant y Ollama; no se auditó con un analizador de tráfico), no hay costo por consulta y el secreto profesional es más simple de defender. Costo: latencia (decenas de segundos por respuesta sin GPU), una consulta a la vez, y la calidad la pone un modelo de 8B. Nube: un modelo mayor mejora el razonamiento y baja la latencia, pero el contenido de los documentos sale del equipo (hay que revisar el tratamiento de datos, la residencia y la retención) y se paga por uso. Esta arquitectura permite cambiar de proveedor sin tocar el resto (`ChatProvider`/`EmbeddingProvider`), pero **no** se hizo ni se evaluó con ninguno en la nube.

## Limitaciones reales (decilas vos antes de que pregunten)

- La evaluación es sintética más dos normas públicas: sirve para comparar configuraciones y detectar regresiones, no para prometer una tasa de acierto con documentos reales. Hay 169 preguntas en total y la medición final tiene n=104: los intervalos de confianza son anchos.
- Latencia de decenas de segundos por respuesta sin GPU; un análisis, minutos.
- Los «escaneos» de la evaluación son imágenes generadas por computadora; no se probó OCR con escaneos reales de baja calidad.
- Tablas: se leen fila por fila pero sin estructura; una consulta sobre una celda puede fallar.
- Datos en reposo sin cifrar; TLS no incluido; Prisma 7 pendiente (4 avisos altos de la CLI, no alcanzables por red).
- Solo se probó en Windows 11 con Docker Desktop. Linux y macOS no se ejecutaron.
- No es asesoramiento jurídico y no incluye normativa ni jurisprudencia propia: solo analiza lo que se sube.
