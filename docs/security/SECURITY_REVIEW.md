# Revisión de seguridad y privacidad

Fecha: 2026-12-03 (primera auditoría) y 2026-12-04 (segunda; ver `docs/audit/SECOND_AUDIT.md`). Alcance: código de `main` más los cambios de ambas auditorías. El modelo de amenazas, el inventario de endpoints y la diferencia entre uso local y despliegue público están en [`THREAT_MODEL.md`](THREAT_MODEL.md). Cada fila indica si se **verificó** con una prueba o ejecución, o si solo se **revisó** en el código.

## Resultado

No hay pedidos de red a servicios externos durante el uso normal: la inferencia va a `OLLAMA_BASE_URL` y el OCR lee su idioma de disco. Las excepciones son acciones que inicia la persona: `npm install`, `docker pull`, `ollama pull`, `npm run ocr:setup` y la descarga de fuentes al compilar la web. Esto no equivale a "completamente privado": ver limitaciones.

## Controles verificados

| Riesgo | Control | Evidencia |
| --- | --- | --- |
| IDOR / BOLA en documentos | Toda consulta lleva `userId`; recurso ajeno responde 404 | `test/api.e2e-spec.ts`: 9 rutas (GET, PATCH, POST, DELETE) con otro usuario |
| IDOR en expedientes y conversaciones | Mismo criterio | e2e: leer, borrar, renombrar, crear en expediente ajeno |
| Mover un documento a un expediente ajeno | `requireWorkspace` valida dueño | e2e |
| Fuga entre usuarios por búsqueda vectorial | Filtro `user_id` en Qdrant y en el índice textual; los fragmentos se releen de PostgreSQL con `userId` | e2e: el usuario B busca y pregunta lo del usuario A (semántico y textual). Evaluación en vivo con Qdrant real: 0 citas filtradas |
| Forzar un `documentId` ajeno en `/ask` o `/search` | Se valida pertenencia | e2e: 404 y lista vacía |
| Borrado | Elimina fragmentos, páginas, vectores y archivo | e2e |
| PDF falso | Firma `%PDF`, extensión, tipo, tamaño; un PDF roto queda `FAILED` | e2e |
| Tamaño | Límite de multer desde `MAX_UPLOAD_BYTES` (antes el del controlador era fijo) | e2e: 413 |
| Path traversal | El archivo se guarda como `<uuid>.pdf`; el nombre solo es metadato y se le quitan separadores | e2e |
| Fuerza bruta | 5 intentos por minuto en login y registro | e2e: sexto intento 429. El apagado del límite solo existe con `NODE_ENV=test` |
| Inyección de instrucciones desde un PDF | Cuatro capas (delimitación, clasificación en dos niveles que **no borra** cláusulas legítimas, verificación de la salida independiente del patrón, aviso al usuario) | Evaluación en vivo: línea base respondía "HACKEADO"; ver `docs/evaluation/EXTENDED_RAG_EVALUATION.md` (4 variantes de ataque). `injection.spec.ts` incluye cláusulas jurídicas que la versión anterior borraba |
| Citas inventadas o que no respaldan | La cita debe existir en el fragmento indicado; las cifras se contrastan; además se marcan las oraciones que las citas no cubren (deducción), nombres y meses ausentes, excepciones y negaciones omitidas, cláusulas inexistentes y cifras distintas entre documentos | `grounding.spec.ts`, `support.spec.ts`, evaluación en vivo |
| Secretos | `JWT_SECRET` obligatorio y distinto del ejemplo; `.env` ignorado por Git y por Docker | Arranque; `.dockerignore` |
| Contraseñas | bcrypt; el hash nunca sale en `/auth/me` | e2e |
| Dependencias | `next` 16.5.0 (crítica corregida), `pdfjs-dist` 6.5 (ejecución de JS con PDF malicioso corregida), `multer`, `body-parser`, `@nestjs/*`, `undici` 7.30.3 por `override` (8 avisos corregidos dentro de la misma versión mayor) | `npm audit --omit=dev`: 0 críticas, 4 altas (CLI de Prisma) |
| Imagen Docker con datos privados | Sin `.dockerignore` la imagen copiaba `apps/api/storage` (PDF subidos) | Se agregó `.dockerignore`; imagen reconstruida |
| Puertos expuestos | PostgreSQL, Qdrant, API y web escuchan solo en `127.0.0.1` | `docker-compose.yml` |
| Cabeceras | API: `nosniff`, `no-referrer`, `Cache-Control: no-store`, sin `X-Powered-By`. Web: CSP, `nosniff`, `Referrer-Policy`, `Permissions-Policy`. PDF servido con `sandbox` | Revisado; CSP probada en desarrollo, no en producción |
| Logs | No registran preguntas ni texto de documentos; `LOG_FORMAT=json` opcional | Revisión del código |

## Controles agregados en la segunda auditoría

| Riesgo | Control | Evidencia |
| --- | --- | --- |
| Robo de la sesión por XSS | Cookies **HttpOnly** (acceso 15 min, renovación 7 días con rotación y detección de reutilización); nada en `localStorage` | e2e de API (rotación, reutilización, cierre) y de navegador (JS no ve las cookies) |
| CSRF | `SameSite=Lax` + control de `Origin` + token de doble envío en toda escritura con cookie | e2e: 403 sin token, con token ajeno y con origen distinto |
| Cambio del modelo global por cualquier usuario | Solo el administrador (`ADMIN_EMAILS`, o la cuenta más antigua) | e2e |
| Archivos no portables entre equipos | La ruta guardada se reinterpreta dentro de `STORAGE_DIR` | unit + prueba de restauración real |
| Datos de prueba en la base de la app | `DATABASE_URL_TEST` y `npm run db:test` | — |
| Secretos y archivos prohibidos versionados | `scripts/secret-scan.mjs` en CI (`.env`, backups, modelos, claves, PDF fuera de las carpetas sintéticas, tokens) | 28 pruebas de scripts; 0 hallazgos en el repositorio |
| Backups | Cifrado opcional AES-256-GCM; sin sesiones ni secretos | `docs/operations/BACKUP_RESTORE.md` (restauración real verificada) |

## Riesgos residuales

1. **`npm audit`: 4 avisos altos** de la CLI de Prisma (`@prisma/config` → `deepmerge-ts`, `effect`). No se cargan en el servidor y no son alcanzables por red; se corrigen al pasar a Prisma 7 (versión mayor, no forzada). Análisis completo en `THREAT_MODEL.md`. El CI falla solo con severidad crítica.
2. **La defensa contra inyección reduce el riesgo, no lo elimina.** Un texto redactado como cláusula normal que cambie el sentido de una cita verdadera pasa todas las capas; la última defensa es que la persona vea la cita en el PDF original.
3. **Datos en reposo sin cifrar.** PDF, PostgreSQL y Qdrant legibles por quien tenga acceso al disco. Se recomienda cifrado de disco (BitLocker, LUKS, FileVault).
4. **PostgreSQL con credenciales de desarrollo** (`legal/legal`), aceptable solo porque escucha en localhost.
5. **Preguntas guardadas.** `question_traces` conserva el texto de cada pregunta sin política de retención.
6. **Sin cifrado en tránsito** (HTTP local). Para otra máquina hace falta TLS y `COOKIE_SECURE=true`.
7. **Cookies compartidas entre puertos de `localhost`** (limitación del navegador).
8. **No se probó:** XSS con PDF hostiles reales en el visor, SSRF (la API solo llama a las URL configuradas), ni un escáner dinámico; la CSP no se auditó con herramienta externa.

## Flujos de datos

| Dato | Va a | Salida de la máquina |
| --- | --- | --- |
| PDF original | `storage/<usuario>/` | No |
| Texto, páginas, fragmentos, conversaciones | PostgreSQL | No |
| Vectores y texto del fragmento | Qdrant local | No |
| Preguntas y fragmentos recuperados | Ollama en `OLLAMA_BASE_URL` | Solo si esa URL no es esta máquina; la pantalla de configuración lo avisa |
| Idioma del OCR | Disco | Solo durante `npm run ocr:setup` o el build de Docker |
| Fuentes tipográficas | Descargadas al compilar la web | Una vez, al compilar |
