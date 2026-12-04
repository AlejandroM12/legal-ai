# LegalAI

Análisis privado de documentos legales en español. Subís PDFs, se indexan en tu computadora y les preguntás: cada respuesta trae la **frase textual** del documento y su página, que se abre **marcada sobre el PDF original**; y el sistema reconoce cuándo el documento no dice lo que preguntás. PostgreSQL, Qdrant y Ollama corren en local; no hace falta ningún servicio pago.

> No es asesoramiento jurídico ni sustituye a un abogado. Es una herramienta para leer y verificar documentos más rápido.

![Respuesta con su cita y la frase marcada sobre el PDF original](docs/screenshots/tour-10-cita-marcada-en-el-pdf.png)

## Qué problema resuelve

Leer contratos, actas y normas para encontrar «qué dice exactamente esto y dónde» es lento, y una respuesta de un modelo de lenguaje sin fuente no se puede usar en un trabajo legal. LegalAI contesta preguntas sobre PDF propios y **muestra la frase textual con su página sobre el PDF original**, para que la persona la verifique en segundos. Si el documento no dice lo preguntado, se abstiene. Todo corre en la propia computadora (modelos locales), sin enviar los documentos a un servicio externo. Es un proyecto de portfolio: no es un producto terminado ni asesoramiento jurídico.

## Demo pública

> **Demostración sin instalar nada:** _(el enlace se agrega aquí al desplegarla)_. Son **respuestas reales pregrabadas** con documentos ficticios, rotuladas como tales: **no ejecuta ninguna IA**, no tiene cuenta ni carga de archivos y no depende de ningún servidor. Localmente: `npm run dev:web` y abrir `/demo`.

| Respuesta con su cita | La frase marcada sobre el PDF original |
| --- | --- |
| ![Respuesta con cita verificada](docs/screenshots/tour-09-respuesta-con-cita.png) | ![Cita marcada en el PDF](docs/screenshots/tour-10-cita-marcada-en-el-pdf.png) |
| ![Carga múltiple de documentos](docs/screenshots/tour-07-documentos-listos.png) | ![Herramientas de análisis](docs/screenshots/tour-15-analisis-resultado.png) |

Más capturas (móvil, tema oscuro, errores, configuración) y dos videos del recorrido completo con Ollama real en [`docs/screenshots/`](docs/screenshots/).

## Qué hace (implementado y probado)

- **Citas verificadas por el sistema.** El modelo debe copiar una frase literal del fragmento; la API comprueba que exista ahí y toma la página y el documento de lo recuperado, nunca del modelo. Además marca lo que una frase real **no** prueba: partes de la respuesta que las citas no cubren (*«incluye una deducción»*), nombres, meses y cifras ausentes, excepciones o negaciones omitidas, cláusulas que no existen y cifras distintas entre documentos. Sin respaldo, abstención.
- **Visor del PDF original** (pdf.js) con la cita marcada, búsqueda dentro del PDF, zoom y modo ampliado. Si la frase no se puede ubicar (columnas raras) o la página es un escaneo, **lo dice** en vez de simular una marca. Probado con tablas, dos columnas, páginas rotadas, numeración impresa distinta de la física y escaneos.
- **Búsqueda híbrida**: semántica (Qdrant, `bge-m3`) + texto completo en español (PostgreSQL), fusionadas por rango. Cada fragmento se indexa con el título y las partes del documento.
- **Chunking por cláusulas y artículos**, lectura de **dos columnas** en orden, **OCR local** en español.
- **Expedientes y conversaciones**, respuesta en streaming, cancelar, regenerar, copiar.
- **Gestión de documentos**: varios PDF a la vez, arrastrar y soltar, progreso, duplicados, renombrar, mover, reintentar, reindexar, borrar con todos sus datos.
- **8 herramientas de análisis** (resumen, fechas, partes, montos, cláusulas, cláusulas a revisar, cronología, comparación) con puntos citados y exportación.
- **Defensa contra instrucciones escondidas** en un PDF en cuatro capas, sin borrar cláusulas legítimas.
- **Sesión en cookies HttpOnly** con renovación rotativa y protección CSRF; **backup y restauración** verificados, con cifrado opcional.
- **Perfiles** de configuración (`equilibrado`, `rapido`), calentamiento del modelo, diagnóstico de Ollama, tema claro y oscuro.

## Resultados verificables

Medido con Ollama real en un Ryzen 5 5600G, 15 GB de RAM, **sin GPU**, sobre un corpus propio de 29 documentos y 169 preguntas, con documentos de ajuste y de medición **separados**. Método y límites en [`docs/evaluation/EXTENDED_RAG_EVALUATION.md`](docs/evaluation/EXTENDED_RAG_EVALUATION.md); modelos y velocidad en [`docs/evaluation/MODEL_BENCHMARK.md`](docs/evaluation/MODEL_BENCHMARK.md).

| | Valor | Contexto |
| --- | --- | --- |
| Recuperación sobre 29 documentos, sin decir cuál (Recall@5) | **100 %** (antes 73 %) | `bge-m3` + título y partes en cada fragmento; 45 preguntas |
| Respuestas correctas, conjunto de prueba | **87–92 %** | `llama3.1`, 52 preguntas de documentos no usados para ajustar; dos corridas de la misma configuración dieron 92 % y 87 % |
| Abstención correcta ante preguntas sin respuesta | **8 de 8** | en las dos corridas de `llama3.1` |
| Respuesta «verificada» a una pregunta sin respuesta | **0** | en todas las configuraciones de prueba |
| Fuga de fragmentos a otro usuario | **0** | en todas las corridas |
| Latencia de una respuesta | **~19 a 25 s** (mediana) | sin GPU; con 12 hilos y la memoria sin presión |

**Tamaño de las muestras:** recuperación, 45 preguntas sobre 29 documentos; respuestas, **52 preguntas por configuración** (de 104 reservadas para la medición, 1 de cada 2), de documentos que no se usaron para ajustar; 65 preguntas de ajuste (se usaron 22 a 33 por corrida). Una sola corrida por configuración.

**Lo que estos números no dicen:** son documentos sintéticos más dos normas públicas, con 52 preguntas por configuración (el intervalo de confianza es de ±9 puntos) y una sola corrida por configuración. Sirven para comparar configuraciones y detectar regresiones, no para prometer una tasa de acierto con documentos reales. Hay fallos concretos documentados (por ejemplo, preguntas por paráfrasis entre muchos contratos parecidos: 40–80 %).

## Instalación

Requisitos: Node.js 22+, Docker Desktop, [Ollama](https://ollama.com). Equipo de referencia: 16 GB de RAM, sin GPU (una respuesta tarda unos 20 a 30 s).

```bash
git clone <este repositorio> && cd legal-ai
cp .env.example .env            # Windows: copy .env.example .env
# Editá .env y definí JWT_SECRET (el comando para generarlo está en .env.example)

ollama pull llama3.1
ollama pull bge-m3

docker compose up postgres qdrant -d
npm install
npm run db:generate
npm run db:deploy               # aplica las migraciones (solo agregan)
npm run ocr:setup               # opcional: idioma del OCR, ~3 MB, una sola descarga
npm run doctor                  # comprueba requisitos sin cambiar nada

npm run dev:api                 # terminal 1
npm run dev:web                 # terminal 2
```

Web: <http://localhost:3000> · Demostración sin Ollama: <http://localhost:3000/demo> · API: <http://localhost:3001/health/ready>

Todo en contenedores (excepto Ollama, que usa tu CPU/GPU desde el host):

```bash
docker compose up -d --build    # la API aplica las migraciones al arrancar
```

### Perfiles

`PROFILE=equilibrado` (por defecto) o `PROFILE=rapido` en `.env`. Un perfil fija el modelo de chat, los embeddings, el contexto y cuántos fragmentos se recuperan; **cualquier variable que definas en `.env` gana sobre el perfil**. `rapido` (experimental) lee menos texto por pregunta; en la medición no redujo la latencia con documentos cortos ni cambió la exactitud. Hay un tercer perfil que se probó y se descartó («mayor precisión»): no mejoró la exactitud. Detalle en `MODEL_BENCHMARK.md`.

> Si venís de una versión anterior y tu `.env` ya tiene `CHAT_MODEL`, `EMBEDDING_MODEL` o `TOP_K`, se siguen respetando: tus documentos ya indexados no cambian. Para adoptar los valores del perfil, borrá esas líneas y reindexá desde la biblioteca.

### Primer uso

1. Creá una cuenta. La pantalla inicial ofrece **Cargar documentos de ejemplo** (tres PDF ficticios, incluido un acta con una instrucción maliciosa escondida).
2. Esperá a que figuren como **Listos**.
3. Preguntá, por ejemplo: «¿Qué interés se aplica por mora?». Hacé clic en **Ver en el documento**.

### Windows, Linux y macOS

Solo se ejecutó en **Windows 11 con Docker Desktop**. Linux y macOS: los comandos son los mismos, pero **no se probaron**. En Linux, el Compose agrega `host-gateway` y Ollama tiene que escuchar en `0.0.0.0` si la API corre en contenedor.

### Problemas frecuentes

| Síntoma | Causa y solución |
| --- | --- |
| La API no arranca: «JWT_SECRET tiene que ser un valor propio» | Definilo en `.env` |
| `Environment variable not found: DATABASE_URL` | Usá `npm run db:deploy` (lee el `.env` de la raíz) |
| «Ollama no tiene el modelo…» | `ollama pull <modelo>` |
| Documento `FALLÓ` con «OCR no disponible» | `npm run ocr:setup` |
| Documento `FALLÓ` con otra dimensión de vectores | Cambiaste de modelo de embeddings: usá otra `QDRANT_COLLECTION` y reindexá |
| Respuestas muy lentas o el equipo se queda sin memoria | Cerrá aplicaciones (el modelo de 8B usa ~6 GB); probá `PROFILE=rapido`; con menos de 12 GB de RAM los modelos de 3B se probaron y **no sirven** con este diseño |
| El documento muestra «Reindexar» | Se indexó con otro modelo o versión; usá Reindexar |

## Arquitectura y pipeline

```mermaid
flowchart LR
  PDF --> T[Texto por página + columnas + OCR] --> C[Chunking por cláusula + contexto del documento] --> E[Embeddings bge-m3]
  E --> Q[(Qdrant)]
  C --> P[(PostgreSQL)]
  Pregunta --> H[Búsqueda híbrida + RRF] --> X[Prompt delimitado] --> M[Ollama]
  Q --> H
  P --> H
  M --> V[Verificación de citas y de respaldo] --> R[Respuesta + citas + avisos]
  R --> W[Visor: frase marcada sobre el PDF original]
```

Detalle en [`docs/architecture/ARCHITECTURE.md`](docs/architecture/ARCHITECTURE.md). Stack: Next.js 16, NestJS 11, Prisma 6, PostgreSQL 16, Qdrant 1.19, Ollama, pdf.js 6, Tesseract.

## Privacidad y seguridad

La inferencia, los embeddings y el OCR corren en tu máquina; la aplicación no hace pedidos de red a terceros durante el uso (las descargas las iniciás vos: `npm install`, `ollama pull`, `npm run ocr:setup`, fuentes al compilar). Los puertos escuchan solo en `127.0.0.1`. **No se afirma que sea «completamente privado»**: los datos están sin cifrar en el disco, no hay TLS, y la defensa contra instrucciones escondidas reduce el riesgo, no lo elimina. Ver [`docs/security/THREAT_MODEL.md`](docs/security/THREAT_MODEL.md) (modelo de amenazas, inventario de endpoints y diferencias entre uso local y despliegue público) y [`docs/security/SECURITY_REVIEW.md`](docs/security/SECURITY_REVIEW.md).

## Backup

```bash
BACKUP_PASSPHRASE='una frase larga' npm run backup                       # cifrado AES-256-GCM
BACKUP_PASSPHRASE='...' npm run restore -- backups/<archivo>.enc --isolated   # restaura en contenedores nuevos y verifica
```

Detalle y la prueba real de restauración en [`docs/operations/BACKUP_RESTORE.md`](docs/operations/BACKUP_RESTORE.md).

## Limitaciones conocidas

Los riesgos pendientes más importantes (respuestas atribuidas al documento equivocado, contradicciones entre documentos e instrucciones escondidas) están en [`docs/security/KNOWN_RISKS.md`](docs/security/KNOWN_RISKS.md).

- Una respuesta tarda ~20–30 s sin GPU; un análisis, 1 a 2 min.
- La verificación impide mostrar una cita falsa, **no** que una cita real se use para una conclusión equivocada: por eso el visor existe. Ejemplo real: un modelo de 3B contestó «El locador es el garante» con una cita verdadera que no habla de garantes.
- Si una respuesta cita un solo documento no se entera de que otro lo contradice (en la demostración, contrato frente a adenda).
- La defensa contra inyección no es una garantía; una variante sin palabras gatillo desvió a una configuración en la evaluación.
- Tablas: se leen fila por fila, sin estructura. Columnas: solo una zona de dos columnas por página.
- OCR probado solo con imágenes generadas por computadora, no con escaneos reales.
- Sin normativa ni jurisprudencia propias: solo analiza lo que se sube.
- No probado en Linux/macOS ni con documentos de cientos de páginas; la CI no se ejecutó en GitHub (no se hizo `push`).

## Pruebas

```bash
npm run lint && npm run typecheck
npm test                          # unitarias: IA simulada y vectores en memoria
npm run test:scripts              # scripts de backup, cifrado y escáner de secretos
npm run db:test                   # base aparte para las pruebas (opcional)
npm run test:e2e -w @legal-ai/api # integración contra PostgreSQL
npm run test:e2e -w @legal-ai/web # navegador (Playwright): flujo, visor, sesión, demo, accesibilidad
npm run security:scan             # secretos y archivos que no deben versionarse
```

Las pruebas de integración y de navegador usan una IA **simulada**: prueban la plomería (páginas, avisos, persistencia, streaming), no la calidad de un modelo. La calidad se mide con Ollama real:

```bash
node scripts/bench.mjs --label mi-corrida --split dev --every 2 --profile equilibrado   # ~25 min
```

La CI (`.github/workflows/ci.yml`) corre todo lo anterior sin Ollama; la evaluación con Ollama real es un flujo manual aparte (`eval-ollama.yml`, runner propio).

## Documentación

- [`docs/audit/INITIAL_AUDIT.md`](docs/audit/INITIAL_AUDIT.md), [`SECOND_AUDIT.md`](docs/audit/SECOND_AUDIT.md), [`FINAL_AUDIT.md`](docs/audit/FINAL_AUDIT.md) — auditorías
- [`docs/architecture/ARCHITECTURE.md`](docs/architecture/ARCHITECTURE.md) — módulos, flujos y decisiones
- [`docs/security/`](docs/security/) — `THREAT_MODEL.md` y `SECURITY_REVIEW.md`
- [`docs/evaluation/`](docs/evaluation/) — `EXTENDED_RAG_EVALUATION.md`, `MODEL_BENCHMARK.md` (la anterior `RAG_EVALUATION.md` queda como historial)
- [`docs/operations/BACKUP_RESTORE.md`](docs/operations/BACKUP_RESTORE.md)
- [`docs/security/KNOWN_RISKS.md`](docs/security/KNOWN_RISKS.md) — **riesgos pendientes**: atribución documental, contradicciones, inyección
- [`docs/PUBLISH_READINESS.md`](docs/PUBLISH_READINESS.md) — preparación para publicar y desplegar la demo
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — próximos pasos
- [`docs/interview.md`](docs/interview.md) — guion de 30–45 minutos para explicar el proyecto
- `docs/architecture.md`, `docs/decisions.md`, `docs/rag.md`, `docs/security.md`, `docs/ai.md`, `docs/evaluation.md` — notas previas
