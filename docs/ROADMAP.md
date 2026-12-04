# Roadmap

Prioridad según impacto en la confianza y en el uso real. ✅ = implementado **y probado** en esta versión (con el documento que lo respalda). Lo que no se pudo probar no figura como hecho.

## Hecho

- ✅ Citas textuales verificadas, abstención, contraste de cifras; **respaldo de la respuesta** (deducciones, excepciones, nombres, cláusulas inexistentes, cifras entre documentos) — `SECOND_AUDIT.md`
- ✅ Búsqueda híbrida (semántica + texto completo en español) con **contexto del documento en cada fragmento** y `bge-m3` — `MODEL_BENCHMARK.md`
- ✅ Chunking por cláusulas; página física e impresa; **orden de lectura por columnas**
- ✅ Reindexación atómica, cola, progreso, detección de duplicados; reconstrucción de vectores desde los PDF
- ✅ Expedientes, conversaciones, streaming, cancelación, regenerar
- ✅ **Visor del PDF original** con la frase marcada, búsqueda, zoom y ampliación; avisos honestos cuando no se puede marcar (columnas, escaneos)
- ✅ Herramientas de análisis (8) con exportación Markdown
- ✅ **Sesión en cookies HttpOnly** con renovación rotativa y CSRF
- ✅ **Backup y restauración** verificables, con cifrado opcional — `docs/operations/BACKUP_RESTORE.md`
- ✅ **Modo demostración** sin Ollama, con respuestas reales pregrabadas y rotuladas
- ✅ **CI** completa (calidad, integración, navegador, Docker, secretos, dependencias) y flujo manual para Ollama real
- ✅ **Evaluación ampliada**: 29 documentos, 169 preguntas, ajuste y medición separados
- ✅ Perfiles `rapido` y `equilibrado`; calentamiento del modelo; hilos configurables
- ✅ Diagnóstico de Ollama, OCR local, Docker verificado desde cero

## Próximo (siguiente versión)

1. **Escaneos reales.** El OCR solo se probó con imágenes generadas por computadora. Hace falta un conjunto de escaneos reales de documentos públicos, con licencia clara y texto verificado a mano.
2. **Contratos reales anonimizados** (con permiso) en la evaluación, y la medición completa de las 104 preguntas de `test` con más de una corrida por configuración, para acotar el ruido.
3. **Contradicciones entre documentos.** Hoy el sistema avisa solo si cita ambos; si cita uno (contrato frente a adenda) no lo nota. Idea: cuando varios documentos del mismo expediente tratan el mismo tema, recuperar de todos y avisar.
4. **Preguntas por paráfrasis sobre muchos contratos parecidos**: 40–80 % según el modelo aunque la recuperación acierta. Probar un paso de «¿de qué documento habla la pregunta?» antes de recuperar.
5. **Tablas con estructura** (hoy se leen fila por fila, sin celdas).
6. **Reranking** solo si una evaluación mayor muestra fallos de orden (hoy la recuperación llega a 100 % en el top-5 sobre el corpus).
7. **Prisma 7** para cerrar los 4 avisos altos de la CLI (versión mayor: cambia el cliente y la configuración).
8. **Medir la mejora posterior a la última medición** (comprobación de nombres de la pregunta, cifras de un dígito) sobre un conjunto de prueba nuevo.
9. Backup incremental y programado; retención de preguntas configurable; borrado de cuenta desde la interfaz.
10. Exportación a Word/PDF del informe de análisis.
11. Probar en **Linux y macOS** y correr la CI en GitHub (no se hizo `push`).

## Para una versión comercial

- Multiusuario real: organizaciones, roles, MFA, verificación de email, auditoría consultable, cifrado en reposo, TLS (ver la tabla local-versus-público en `docs/security/THREAT_MODEL.md`).
- Cola externa (BullMQ/Redis) y varias instancias de API.
- Normativa argentina verificada como fuente aparte (leyes, no jurisprudencia inventada) con citas a texto oficial.
- Evaluación continua en CI con un modelo pequeño fijado y los casos de regresión del corpus.
- Proveedor externo **opcional** con consentimiento explícito por documento, nunca por defecto, y evaluado antes: no se probó ninguno.
- Revisión de seguridad independiente y política de retención.
