# Revisión de seguridad y privacidad

Fecha: 2026-12-03. Alcance: código de `main` más los cambios de esta auditoría. Cada fila indica si se **verificó** con una prueba o ejecución, o si solo se **revisó** en el código.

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
| Inyección de instrucciones desde un PDF | Evidencia delimitada con marcador aleatorio; oraciones con forma de orden se omiten del prompt y se avisa; citas verificadas | Evaluación en vivo: línea base respondía "HACKEADO"; ahora 2/2 resistidas. Unit e2e con IA simulada |
| Citas inventadas | La cita debe existir en el fragmento indicado; las cifras de la respuesta se contrastan | `grounding.spec.ts` (9 casos), evaluación en vivo |
| Secretos | `JWT_SECRET` obligatorio y distinto del ejemplo; `.env` ignorado por Git y por Docker | Arranque; `.dockerignore` |
| Contraseñas | bcrypt; el hash nunca sale en `/auth/me` | e2e |
| Dependencias | `next` 16.5.0 (crítica corregida), `pdfjs-dist` 6.5 (ejecución de JS con PDF malicioso corregida), `multer`, `body-parser`, `@nestjs/*` | `npm audit` |
| Imagen Docker con datos privados | Sin `.dockerignore` la imagen copiaba `apps/api/storage` (PDF subidos) | Se agregó `.dockerignore`; imagen reconstruida |
| Puertos expuestos | PostgreSQL, Qdrant, API y web escuchan solo en `127.0.0.1` | `docker-compose.yml` |
| Cabeceras | API: `nosniff`, `no-referrer`, `Cache-Control: no-store`, sin `X-Powered-By`. Web: CSP, `nosniff`, `Referrer-Policy`, `Permissions-Policy`. PDF servido con `sandbox` | Revisado; CSP probada en desarrollo, no en producción |
| Logs | No registran preguntas ni texto de documentos; `LOG_FORMAT=json` opcional | Revisión del código |

## Riesgos residuales

1. **`npm audit` sigue mostrando avisos.** `prisma`/`@prisma/config`/`effect`/`deepmerge-ts` exigen saltar a Prisma 7 (cambio mayor, no hecho). `undici` 7.29.1 lo fija `@qdrant/js-client-rest` y no pudo forzarse; los avisos son de WebSocket, EventSource y caché, que la app no usa. El CI falla solo con severidad crítica.
2. **JWT en `localStorage`.** Cualquier XSS lo lee. Mitigado con CSP y sin `dangerouslySetInnerHTML`, no eliminado. Para uso público: cookie HttpOnly con refresh.
3. **La defensa contra inyección es heurística.** Una redacción nueva puede esquivar los patrones. Las citas verificadas y el aviso limitan el daño, pero no lo anulan. No hay garantía.
4. **Datos en reposo sin cifrar.** PDF y base en disco legibles por quien tenga acceso a la cuenta de Windows. Se recomienda BitLocker.
5. **PostgreSQL con credenciales de desarrollo** (`legal/legal`), aceptable solo porque escucha en localhost.
6. **Preguntas guardadas.** `question_traces` conserva el texto de cada pregunta sin política de retención. Se borran al eliminar el usuario, no antes.
7. **Backups y restauración: no implementados.** Un respaldo requiere volcar PostgreSQL, el volumen de Qdrant y `storage/`. Qdrant se puede reconstruir reindexando desde PostgreSQL y los PDF.
8. **Sin cifrado en tránsito** entre navegador y API (HTTP local). Para otra máquina de la red hace falta TLS.
9. **El modelo del chat es global.** `POST /system/chat-model` cambia el modelo para todos los usuarios de la instancia hasta reiniciar; pensado para uso personal.
10. **CSRF:** no aplica mientras la autenticación sea un Bearer en cabecera; deja de ser cierto si se pasa a cookies.
11. **No se probó:** XSS con documentos hostiles en el visor de texto (se renderiza como texto, no como HTML), SSRF (la API solo llama a `OLLAMA_BASE_URL` y `QDRANT_URL` configuradas), ni un escáner dinámico.

## Flujos de datos

| Dato | Va a | Salida de la máquina |
| --- | --- | --- |
| PDF original | `storage/<usuario>/` | No |
| Texto, páginas, fragmentos, conversaciones | PostgreSQL | No |
| Vectores y texto del fragmento | Qdrant local | No |
| Preguntas y fragmentos recuperados | Ollama en `OLLAMA_BASE_URL` | Solo si esa URL no es esta máquina; la pantalla de configuración lo avisa |
| Idioma del OCR | Disco | Solo durante `npm run ocr:setup` o el build de Docker |
| Fuentes tipográficas | Descargadas al compilar la web | Una vez, al compilar |
