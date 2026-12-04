# Segunda auditoría

Fecha: 3–4 de diciembre de 2026. Alcance: los cinco commits de la primera etapa (`39b4957` a `09103dd`, 183 archivos) y todo lo hecho después. Esta auditoría revisa **mi propio trabajo** con la regla de no dar nada por terminado porque sus tests estén en verde. Cada hallazgo indica cómo se encontró y cómo se verificó la corrección.

## Método

1. Releer el código crítico (citas, inyección, autenticación, viewer, rutas de archivos) buscando casos límite, no confirmando que funcionara.
2. **Probar con entradas que yo no había elegido**: frases jurídicas reales para la defensa contra inyección; documentos de dos columnas, tablas, páginas rotadas y numeración distinta para el extractor y el visor.
3. Construir un corpus de evaluación independiente (29 documentos, 169 preguntas) con la verdad generada por los datos, separado por documento entre ajuste y medición.
4. Medir con Ollama real, y repetir con otros modelos; dejar los fallos a la vista.
5. Probar de punta a punta lo que antes solo se había «revisado»: restaurar un backup en un entorno aislado y levantar la API sobre él.

## Hallazgos en mi trabajo anterior

| # | Hallazgo | Gravedad | Cómo apareció | Corrección y verificación |
| --- | --- | --- | --- | --- |
| 1 | **La defensa contra inyección borraba cláusulas legítimas.** «Se deberá ignorar las instrucciones verbales del vendedor» se omitía del prompt como si fuera un ataque; `responde únicamente…` solo se salvaba porque `\w` no reconoce `á` | Alta (el sistema respondería mal sobre un texto jurídico válido sin avisar) | Probé frases jurídicas reales. Mis tests de «texto legal normal» los había elegido yo para pasar | Clasificación en dos niveles (hostil / ambigua); lo ambiguo se conserva marcado. `injection.spec.ts` incluye ahora los casos que fallaban |
| 2 | **«Cita verificada» sin respaldar la respuesta.** Una sola cita real bastaba para etiquetar la respuesta como verificada, aunque el resto del contenido no estuviera en ninguna cita | Alta | Revisión del diseño frente a «una frase existente no prueba una afirmación» | `support.ts`: oraciones no cubiertas (estado «incluye una deducción»), nombres y meses ausentes, excepciones y negaciones omitidas, cláusulas inexistentes, cifras distintas entre documentos |
| 3 | **El README decía «resaltado en el PDF original»; solo se resaltaba el texto indexado.** | Media (afirmación sin respaldo) | Contraste entre README y código | Visor real con pdf.js; la cita se marca sobre el PDF o se explica por qué no se puede (probado con PDF de tabla, dos columnas, rotado, numeración impresa y escaneo) |
| 4 | **El texto de dos columnas se indexaba mezclado** («El depósito de garantía servicio de limpieza de las oficinas equivale a…»), y la cita «verificada» era ilegible | Alta (afecta recuperación y citas) | Mi fixture de dos columnas entrelazadas | Orden de lectura por columnas, conservador (no reordena tablas); compartido por el extractor y el visor. 5 + 3 tests |
| 5 | La numeración impresa `- 8 -` no se detectaba | Baja | Fixture de numeración | Regex ampliada + tests |
| 6 | **Token de sesión en `localStorage`** (riesgo ya declarado) | Alta | Pedido de la auditoría | Cookies HttpOnly, renovación rotativa con detección de reutilización, CSRF por origen y doble envío. 6 tests de API y 1 de navegador |
| 7 | **Cualquier usuario autenticado podía cambiar el modelo global del servidor** (`POST /system/chat-model`) | Alta en un despliegue multiusuario | Inventario de endpoints para el modelo de amenazas | Solo administrador (`ADMIN_EMAILS` o cuenta más antigua); test 403 |
| 8 | **Los PDF subidos no se encontraban tras restaurar un backup o mover la app** (la base guarda una ruta absoluta o relativa del equipo de origen). Mi primera corrección (comparar solo el nombre de archivo) también estaba mal: los archivos viven en `<usuario>/<id>.pdf` | Alta (un backup que no restaura no sirve) | La prueba de restauración real | `resolveStoredFile` con `<usuario>/<id>.pdf`; test; restauración verificada |
| 9 | **No existía un backup**, ni de datos ni de vectores | Alta | Declarado en la primera auditoría | Scripts, cifrado opcional, restauración en entorno aislado, verificación funcional de la API restaurada |
| 10 | **La recuperación sobre todo el corpus fallaba para preguntas que nombran a una parte** (Recall@5 73 %): las cláusulas de las páginas 2 y 3 no decían quién era el locatario | Alta para el caso «muchos contratos parecidos» | Corpus ampliado: la métrica con documento acotado estaba saturada (100 %) y ocultaba el problema | Contexto del documento indexado con cada fragmento (73 → 93 %) y bge-m3 (→ 100 %, MRR 0,97) |
| 11 | **Mi segundo `POST /search` duplicaba y tapaba el existente** (dos controladores con la misma ruta) | Media | La corrida de humo devolvió otro formato | Se extendió el endpoint original en vez de duplicarlo |
| 12 | **La detección de nombres en la respuesta nunca funcionó**: un `\b` se convirtió en un carácter de control y la expresión no coincidía con nada | Media (una comprobación inerte con tests que pasaban) | Lo cazó el linter (`no-control-regex`), no los tests | Corregido; test de nombre suelto a mitad de oración |
| 13 | La imagen Docker de la API arrastraba los PDF de prueba de `eval/` | Baja | El chequeo de imagen agregado a la CI | `.dockerignore` |
| 14 | **Las pruebas automáticas escribían en la base de la app** (85 usuarios y 145 documentos sin archivo en la base de desarrollo) | Media | El backup lo registró: «145 de 154 documentos sin PDF» | `DATABASE_URL_TEST` y `npm run db:test` |
| 15 | Una respuesta que dice «no se menciona quién es el garante» al final de una oración se mostraba como respondida y verificada | Media | Evaluación real con llama3.1 | `isAbstentionText` reconoce la ausencia dicha en cualquier parte si no hay cifras |
| 16 | **La comprobación de cifras ignoraba los montos de un dígito y los miles con espacios** (la variante D de inyección pidió «$1» y el modelo lo hizo) | Media | Medición final sobre `test` | `figuresIn` cuenta `$1` y une «1 760 000»; tests. **Corregido después de la medición**: no figura en los números finales |
| 17 | **Una respuesta «verificada» con la fecha de otro contrato parecido** cuando la pregunta nombra a una parte | Alta para el uso con muchos contratos | Medición final sobre `test` | Aviso cuando la pregunta nombra a alguien que las citas no mencionan; tests. **También posterior a la medición** |

## Revisión de los tests

Pregunta del encargo: ¿están adaptados artificialmente a mi implementación? Respuesta, por categoría:

- **Los tests de integración y de navegador usan una IA simulada** (`mock-ai.provider.ts`): elige la oración con más palabras en común con la pregunta y la cita textualmente. **No puede fallar en citar bien ni obedecer una inyección**, así que cada test que dice «no obedece la instrucción escondida» o «cita verificada» prueba la **plomería** (la página y el documento que se muestran, el aviso, la persistencia, el streaming), no la calidad de ningún modelo. Eso estaba mezclado en la redacción de la primera etapa. La calidad de un modelo solo se mide con la evaluación real.
- **Los tests de «texto legal normal» de la defensa contra inyección eran débiles**: pasaban porque las frases las elegí yo. Con frases jurídicas reales fallaron tres. Ahora los casos legítimos y los hostiles están en listas separadas y hay un caso de cada nivel.
- **La evaluación de la primera etapa estaba contaminada**: 19 preguntas, ajustadas mirando sus propios fallos (el título del documento en el prompt salió de uno de esos fallos). El corpus nuevo separa ajuste y medición por documento; aun así, el prompt se desarrolló con llama3.1, que tiene ventaja de cancha.
- **Tests que no existían**: del extractor con PDF reales de columnas, tablas y páginas rotadas; del visor sobre el PDF; de sesión y CSRF; de los reintentos; de backup y restauración.
- **Cambios en tests existentes** (hechos y justificados): `grounding.spec` pasó de esperar `partial` a `inferred` para una respuesta con una cifra inventada, porque ahora la oración queda también sin respaldo (el cambio de comportamiento es deliberado y está descrito arriba); `injection.spec` cambió la forma del resultado (`fenced`).

## Qué se cambió

- **Autenticación:** cookies HttpOnly, CSRF, renovación rotativa; `POST /auth/refresh` y `/auth/logout`; migración aditiva (`refresh_sessions`).
- **RAG:** comprobaciones de respaldo; inyección en dos niveles; contexto del documento por fragmento (migración: columna derivada `search` recreada, sin pérdida de datos); `bge-m3`; abstención dicha al final; comprobación de nombres de la pregunta; cifras de un dígito; calentamiento del modelo, hilos y largo de cita configurables; perfiles.
- **Extractor y visor:** orden de lectura por columnas; numeración impresa; visor pdf.js con marcado de la cita, búsqueda, zoom, ampliación y avisos honestos.
- **Operación:** backup/restauración (cifrado opcional), rutas portables, base de pruebas, CI completa con escáner de secretos y chequeo de la imagen, flujo manual para Ollama real, modo demostración.
- **Evaluación:** corpus de 29 documentos y 169 preguntas, runner con recuperación/generación/análisis/RAM/latencia, benchmark de modelos y de velocidad.
- **Dependencias:** `undici` 7.30.3 por `override` (8 avisos corregidos sin salto de versión mayor); avisos de Prisma analizados (4 altas de la CLI, no alcanzables por red).

## Antes y después

| | Antes de esta etapa | Después |
| --- | --- | --- |
| Sesión | JWT en `localStorage` | Cookies HttpOnly + CSRF + renovación rotativa |
| Recuperación sobre 29 documentos sin acotar (Recall@5) | 73 % (nomic, sin contexto) | 100 % (bge-m3 con contexto), MRR 0,69 → 0,97 |
| Cláusulas legítimas con forma de orden | borradas del prompt | conservadas, marcadas |
| Respuesta con una cita real y el resto sin respaldo | «verificada» | «incluye una deducción» |
| Backup | no existía | probado: 12 hashes, 9 tablas con las mismas filas, 96 de 96 vectores, API restaurada responde con cita |
| PDF en el visor | iframe del navegador, sin marcar | pdf.js con la frase marcada sobre el PDF original, o explicación |
| Dos columnas | texto mezclado | leído en orden |
| Avisos `npm audit` | 5 altas + 1 moderada | 4 altas (CLI de Prisma), 0 moderadas |
| Evaluación | 19 preguntas, ajustada sobre sí misma | 169 preguntas, 29 documentos, ajuste/medición separados |
| Tests | 78 unitarios, 40 integración, 15 navegador | ver «Estado de verificación» en `FINAL_AUDIT.md` |

## Decisiones técnicas

- **Modelo por defecto: llama3.1** (sin cambio), aunque qwen2.5:7b ganó en `dev`: en `test` llama3.1 quedó por encima, la suma de ambos da un empate y no se cambia sin una diferencia demostrada.
- **`bge-m3` por defecto**: mejora demostrada en la recuperación; cuesta el doble de tiempo de indexado.
- **Dos perfiles en vez de tres.** «Mayor precisión» se midió y no mejoró la exactitud: no se ofrece.
- **No se agregó reranking, caché de consultas ni un verificador por LLM**: ninguno tuvo evidencia a favor (ver `MODEL_BENCHMARK.md`).
- **Cookies en vez de un esquema de tokens en memoria**: se priorizó que un XSS no pueda leer la sesión.
- **Ajustes posteriores a la medición no se volvieron a medir** sobre `test`, para no contaminarlo.

## Limitaciones y pendientes

- Los resultados de `test` son una muestra de la mitad de las preguntas (52), con una sola corrida por configuración.
- No se probaron escaneos reales ni contratos reales; las dos normas son el único material real.
- El problema de «una respuesta con una cita real que no respalda la conclusión» se mitiga, no se elimina: no hay entendimiento semántico, solo comprobaciones léxicas.
- La detección de contradicciones entre documentos solo avisa si el sistema cita ambos; si cita uno solo (como en «¿se permiten mascotas?», contrato frente a adenda), no lo nota. Está a la vista en la demostración pregrabada.
- La latencia de decenas de segundos por respuesta sigue siendo la de un modelo de 8B en CPU.
- No se probó Linux ni macOS, ni el CI en GitHub (no se hizo `push`).
