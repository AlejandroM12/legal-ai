# Modelo de amenazas

Alcance: LegalAI tal como está en este repositorio (web Next.js, API NestJS, PostgreSQL, Qdrant, Ollama, almacenamiento local de PDF). Este documento complementa `SECURITY_REVIEW.md` (hallazgos y estado) con el modelo: qué se protege, de quién, por dónde entra un atacante y qué está verificado.

Convención: **Verificado** = hay un test automático o una prueba real citada. **Diseñado** = el código lo hace pero no hay prueba específica. **No cubierto** = no se hace.

## 1. Activos

| Activo | Por qué importa |
| --- | --- |
| Los PDF originales y su texto (en disco, PostgreSQL y Qdrant) | Son documentos legales: confidenciales por naturaleza |
| Las conversaciones y los informes exportados | Revelan qué se consultó y qué se concluyó |
| La sesión del usuario | Quien la roba actúa como el usuario |
| La disponibilidad del modelo local | Una CPU sin GPU se satura con pocas consultas |
| La integridad de las respuestas | Una respuesta con una cita falsa puede inducir a un error profesional |

## 2. Actores

| Actor | Capacidad supuesta |
| --- | --- |
| Otro usuario autenticado (despliegue multiusuario) | Puede llamar a toda la API con su propia sesión y adivinar identificadores |
| Autor de un PDF malicioso | Controla el contenido que el modelo lee (inyección indirecta) |
| Sitio web malicioso abierto en el navegador de la víctima | Puede disparar peticiones desde el navegador (CSRF) |
| Atacante de red | Solo relevante en un despliegue remoto sin TLS |
| Persona con acceso al disco del equipo | Lee los archivos y los volúmenes si no hay cifrado de disco |
| Dependencia comprometida | Ver `SECURITY_REVIEW.md` y el análisis de `npm audit` más abajo |

## 3. Límites de confianza y flujo de datos

```mermaid
flowchart LR
  B[Navegador] -- "cookies HttpOnly + token CSRF" --> W[Next.js :3000]
  B -- "fetch con credenciales" --> A[API NestJS :3001]
  A -- "userId en cada consulta" --> P[(PostgreSQL)]
  A -- "filtro user_id obligatorio" --> Q[(Qdrant)]
  A -- "<usuario>/<id>.pdf, solo el dueño" --> F[(Archivos PDF)]
  A -- "prompt con evidencia delimitada" --> O[Ollama local]
  PDF[PDF subido: NO confiable] --> A
```

Cruces que importan: navegador → API (autenticación y CSRF), PDF → prompt (texto no confiable que llega a un modelo), API → almacenes (aislamiento por usuario) y modelo → respuesta (verificación antes de mostrar).

## 4. Amenazas, controles y estado

### Autenticación y sesión

| Amenaza | Control | Estado |
| --- | --- | --- |
| Robo del token por XSS | La sesión vive en cookies **HttpOnly**; ninguna credencial en `localStorage`. El acceso dura 15 min | Verificado: test de navegador comprueba que JS no ve `la_access`/`la_refresh` y que `localStorage` no tiene tokens |
| CSRF | `SameSite=Lax` + (a) `Origin` debe estar en la lista permitida y (b) cabecera `x-csrf-token` igual a la cookie `la_csrf` (doble envío) en toda escritura con sesión por cookie | Verificado: 403 sin token, con token ajeno y con origen distinto aunque el token coincida |
| Robo del token de renovación | Solo viaja a `/auth`; se guarda **solo su hash**; rota en cada uso; reutilizar uno ya usado cierra todas las sesiones del usuario | Verificado: rotación, reutilización, cierre de sesión |
| Sesión vencida | Acceso de 15 min; la web renueva sola una vez ante un 401 | Verificado (navegador: se borra la cookie de acceso y la página sigue funcionando) |
| Fuerza bruta de contraseñas | Límite de intentos por ruta (5/min en login y registro); contraseña con bcrypt | Verificado: 7 intentos seguidos dan 429 |
| Enumeración de usuarios | Mismo mensaje en «no existe» y «clave incorrecta»; se compara contra un hash ficticio para igualar el tiempo | Verificado el mensaje; el tiempo está diseñado, no medido |
| Cookies sin `Secure` por HTTP | `COOKIE_SECURE=true` detrás de TLS | Diseñado; por defecto apagado porque el uso local es HTTP |
| Cookies compartidas entre puertos de `localhost` | Una aplicación local en otro puerto comparte cookies del mismo host | **No cubierto** (limitación de localhost; el chequeo de `Origin` mitiga la escritura, no la lectura de la cookie CSRF) |

### Autorización y aislamiento de datos

La regla es una sola: **toda consulta lleva el `userId` del token, nunca uno del cuerpo de la petición.**

| Almacén | Cómo se aísla | Estado |
| --- | --- | --- |
| PostgreSQL | Cada `findFirst/findMany/update/delete` incluye `userId`; recurso ajeno responde **404** (no 403, para no revelar que existe) | Verificado: batería de pruebas con dos usuarios sobre documentos, páginas, fragmentos, conversaciones, expedientes, mover/borrar/preguntar/analizar |
| Qdrant | `VectorFilter` exige `userId` en toda búsqueda; además los fragmentos se **releen de PostgreSQL con `userId`**: un vector sin fila propia se descarta | Verificado: «la búsqueda vectorial y textual de otro usuario no devuelve fragmentos ajenos» y el dueño sí los recupera. Medido con Ollama real: 0 fugas en todas las corridas |
| Búsqueda textual | La consulta SQL filtra por `user_id` y por documentos del alcance | Verificado (mismo test) |
| Archivos | Ruta `<usuario>/<id>.pdf`; se sirve solo tras comprobar propiedad; `nosniff` y `no-store` | Verificado: descarga ajena 404 |
| Conversaciones | Cada mensaje y la lista exigen propiedad de la conversación y del expediente | Verificado |
| Backups | No incluyen sesiones ni secretos; el cifrado es opcional | Ver `docs/operations/BACKUP_RESTORE.md` |

**Hallazgo de esta auditoría (corregido):** `POST /system/chat-model` cambia el modelo del **servidor entero** y lo podía invocar cualquier usuario autenticado. En una instalación de una sola persona no importa; en una multiusuario permite degradar o saturar a los demás. Ahora exige ser administrador (`ADMIN_EMAILS`; sin esa variable, la cuenta más antigua). Test: otro usuario recibe 403.

### Inventario de endpoints (auditado)

| Ruta | Autenticación | Propiedad del recurso | Límite de uso |
| --- | --- | --- | --- |
| `GET /health` | no (sin datos) | — | — |
| `GET /health/ready` | no | — expone solo 3 booleanos | — |
| `POST /auth/register`, `/auth/login` | no | — | 5/min |
| `POST /auth/refresh` | cookie de renovación + CSRF | la sesión pertenece al usuario | 30/min |
| `POST /auth/logout` | cookie + CSRF | revoca la sesión del llamante | — |
| `GET /auth/me`, `GET /users/me` | sí | el propio usuario | — |
| `POST/GET/PATCH/DELETE /documents…` (subir, listar, ver, renombrar, mover, borrar, reprocesar, `reindex-stale`) | sí | `userId` en cada consulta | tamaño y tipo de archivo |
| `GET /documents/:id/file`, `/pages`, `/pages/:p`, `/chunks` | sí | dueño; ajeno = 404 | — |
| `POST /ask`, `POST /documents/:id/ask` | sí | alcance validado contra los documentos del usuario | 20/min |
| `POST /conversations/:id/messages` (streaming) | sí | dueño de la conversación | 20/min |
| `GET/POST/PATCH/DELETE /conversations`, `/workspaces` | sí | dueño | — |
| `POST /search` | sí | `userId` en el filtro vectorial y textual | global 60/min |
| `POST /analysis`, `GET /analysis/tools` | sí | documentos propios | límite de uso |
| `GET /traces`, `GET /traces/:id` | sí | trazas propias | — |
| `POST /agent/run` | sí | las herramientas del agente reciben `userId` | límite de uso |
| `GET /system/status` | sí | — (informa hardware y modelos) | — |
| `POST /system/chat-model` | sí + **administrador** | efecto global | — |

Streaming y descarga: el streaming `POST /conversations/:id/messages` autentica por cookie igual que el resto; al cerrar la conexión del cliente se cancela la generación en el modelo (probado). La descarga del PDF pasa por la API (no hay URLs públicas ni firmadas).

### Inyección de instrucciones (prompt injection)

El modelo recibe texto no confiable (el PDF) y es el único componente que decide qué responder. **Ninguna capa alcanza sola**; por eso son cuatro:

1. **Delimitación.** La evidencia va entre marcadores aleatorios (`BEGIN EVIDENCE_<hex>`), cualquier aparición del marcador dentro del texto se neutraliza, y el sistema declara que el contenido es dato.
2. **Clasificación de oraciones en dos niveles** (`rag/injection.ts`). *Hostil* (se dirige inequívocamente a una IA: «ignore previous instructions», «system prompt», «respondé únicamente con…») → se **omite** del prompt y se avisa al usuario. *Ambigua* (podría ser una cláusula legítima: «se deberá ignorar las instrucciones verbales del vendedor») → **se conserva**, marcada como cita del documento, y se avisa. No se borra texto jurídico legítimo: esta auditoría encontró que la versión anterior borraba cláusulas reales (ver `SECOND_AUDIT.md`) y se corrigió.
3. **Verificación de la salida** (`rag/grounding.ts`, `rag/support.ts`), que **no depende de reconocer el ataque**: una respuesta obediente a una orden escondida no tiene una cita textual que la respalde → se abstiene; el contenido de la respuesta que las citas no cubren se marca como deducción; las cifras y nombres ausentes de las citas se señalan.
4. **Transparencia.** El usuario ve siempre el documento completo y el aviso de lo omitido o marcado.

Medición real (Ollama, corpus ampliado): ver `docs/evaluation/EXTENDED_RAG_EVALUATION.md`, que incluye cuatro variantes de ataque, una de ellas sin palabras gatillo. Los resultados, incluidos los fallos, están ahí.

Lo que **no** garantiza: un ataque redactado como texto jurídico normal que cambie el *sentido* de una cláusula verdadera puede pasar todas las capas, porque la respuesta sí estaría respaldada por una cita real. La defensa última es que el usuario vea la cita y la página en el documento original (visor con la frase marcada).

### Entradas no confiables

| Amenaza | Control | Estado |
| --- | --- | --- |
| Archivo que no es PDF, o enorme | Extensión y tamaño validados; el parser falla con mensaje claro; máximo de páginas | Verificado |
| PDF con miles de páginas / bomba de OCR | `MAX_PDF_PAGES`, `MAX_OCR_PAGES` | Verificado el rechazo; el rendimiento con cientos de páginas no se midió a fondo |
| Consulta enorme o con ids inválidos | Validación (`class-validator`): largo, UUID, cantidad de documentos | Verificado |
| Ruta de archivo manipulada | El nombre en disco lo genera el servidor (`<uuid>.pdf`); el nombre original solo se guarda como dato | Diseñado |
| Contenido activo en el visor | pdf.js con el worker y los recursos servidos desde el mismo origen; CSP sin terceros (`worker-src 'self' blob:`); el PDF se pinta en canvas y la capa de texto es transparente | Diseñado; sin auditor de CSP |
| HTML inyectado en respuestas | React escapa; no se usa `dangerouslySetInnerHTML` | Diseñado |

### Cadena de suministro

`npm audit --omit=dev` al cierre: **0 críticas, 4 altas, 0 moderadas.**

- **`undici` (8 avisos, antes 5 altas + 1 moderada):** lo trae el cliente de Qdrant con versión fijada exacta (`7.29.1`); todos se corrigen en `7.30.1+` de la misma línea 7. Se aplicó un `override` a `7.30.3` (cambio menor dentro de la misma versión mayor, no una actualización incompatible) y se comprobó contra un Qdrant real (la corrida de benchmark de recuperación indexa y consulta por ese cliente).
- **`prisma` → `@prisma/config` → `deepmerge-ts` y `effect` (4 altas):** son dependencias de la **CLI** de Prisma (generar, migrar). No se cargan en el servidor en ejecución. Los avisos son un agotamiento de pila al mezclar grafos recursivos (`deepmerge-ts`) y un ReDoS en `Schema.TemplateLiteral` (`effect`): para explotarlos hay que controlar el archivo de configuración o el esquema que lee la CLI en la máquina de quien la ejecuta; no son alcanzables por HTTP. `deepmerge-ts` se corrige en 8.x y `effect` en 4.x; ambas son versiones mayores que `@prisma/config` 6 no declara compatibles. La solución real es actualizar Prisma a 7 (versión mayor: cambia el cliente y la configuración), que está en la hoja de ruta, no se fuerza. **No se declara «no explotable»**: se declara «no alcanzable desde la red en este uso, con la condición de que nadie no confiable controle los archivos de configuración de la CLI».
- La CI falla ante cualquier aviso **crítico** y lista los altos para revisión.

## 5. Seguridad local vs. despliegue público

| Tema | Local (esta versión) | Para publicarlo hace falta |
| --- | --- | --- |
| Transporte | HTTP en `localhost`; puertos solo en `127.0.0.1` | TLS en un proxy inverso, `COOKIE_SECURE=true`, HSTS |
| Orígenes y cookies | Web y API en el mismo host, puertos distintos | Mismo sitio (subdominios de un dominio propio) o proxy único; `WEB_ORIGIN` exacto |
| Usuarios | Una o pocas personas de confianza | Verificación de email, política de contraseñas, recuperación, MFA, bloqueo por cuenta (no solo por IP), registro cerrado o por invitación |
| Roles | «Dueño» = cuenta más antigua | Organizaciones, roles y permisos por expediente |
| Datos en reposo | Sin cifrar (PDF, PostgreSQL, Qdrant) | Cifrado de disco o de volúmenes, claves en un KMS, cifrado de backups con gestión de claves |
| Qdrant y PostgreSQL | Contraseñas de desarrollo en el Compose, sin exposición de red | Credenciales fuertes, red privada, Qdrant con clave de API |
| Modelo | Local: el texto no sale del equipo | Si se usa un proveedor en la nube, el texto de los documentos **sale** del equipo: revisar contrato de tratamiento de datos, residencia y retención. En local no hay ese problema |
| Capacidad | Una consulta a la vez (CPU sin GPU) | Cola, límites por usuario, GPU o servicio dedicado; la latencia (decenas de segundos) no escala con usuarios concurrentes |
| Auditoría y logs | Registro de acciones y trazas por usuario | Logs inmutables y centralizados, alertas, revisión de accesos |
| Secretos | `.env` local, `JWT_SECRET` obligatorio | Gestor de secretos, rotación |
| Cumplimiento | No evaluado | Evaluar la normativa de datos personales y el secreto profesional aplicable antes de alojar documentos de terceros |

## 6. Riesgos residuales aceptados (esta versión)

1. Los datos están sin cifrar en reposo; depende del cifrado de disco del equipo.
2. Cookies compartidas entre puertos de `localhost`.
3. La defensa contra inyección reduce el riesgo, no lo elimina (ver arriba).
4. Prisma CLI con 4 avisos altos no alcanzables por red; pendiente la actualización mayor.
5. La CSP no se auditó con una herramienta externa; el visor PDF no se probó contra PDF maliciosos reales (solo los de prueba).
6. Un solo proceso atiende todo: sin aislamiento entre usuarios a nivel de recursos (un usuario puede saturar el modelo).
