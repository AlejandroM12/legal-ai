# Roadmap

Prioridad según impacto en la confianza y en el uso real. Lo marcado ✅ está implementado y probado en esta versión.

## Hecho

- ✅ Citas textuales verificadas, abstención, contraste de cifras
- ✅ Búsqueda híbrida (semántica + texto completo en español)
- ✅ Chunking por cláusulas; página física e impresa
- ✅ Reindexación atómica, cola, progreso, detección de duplicados
- ✅ Expedientes, conversaciones, streaming, cancelación, regenerar
- ✅ Visor con cita resaltada
- ✅ Herramientas de análisis (resumen, fechas, partes, montos, cláusulas, cláusulas a revisar, cronología, comparación) con exportación Markdown
- ✅ Diagnóstico de Ollama, selector de modelo, límites y concurrencia
- ✅ OCR en español con datos locales
- ✅ Docker reparado y verificado desde cero

## Próximo (siguiente versión)

1. **Más corpus de evaluación.** Hoy son 19 preguntas sobre 4 PDF sintéticos de pocas páginas: sirve para detectar regresiones, no para estimar tasas. Falta un conjunto de 100+ preguntas con documentos largos (50+ páginas), tablas y dos columnas.
2. **Medir modelos alternativos en el 5600G**: `llama3.2:3b`, `qwen2.5:7b`, `gemma2:9b` y embeddings `bge-m3` o `multilingual-e5` frente a `nomic-embed-text`, con el mismo evaluador (`npm run eval:live`). No se cambió ninguno sin medir.
3. **Reranking** solo si la evaluación mayor muestra fallos de orden (hoy no se observaron).
4. **Resaltado dentro del PDF original.** Hoy se resalta en el texto indexado; el visor nativo del navegador no permite marcar. Requiere pdf.js en el cliente con capa de texto.
5. **Tablas y dos columnas.** pdfjs entrega el orden del contenido; una tabla puede quedar aplanada.
6. **Cookie HttpOnly** y refresh de sesión; recuperación de contraseña.
7. **Backup y restauración** como comando (`npm run backup` / `restore`).
8. **Retención de preguntas** configurable y borrado de cuenta desde la interfaz.
9. **Exportación a Word/PDF** del informe de análisis.
10. **Prisma 7** para cerrar los avisos de `npm audit`.

## Para una versión comercial

- Multiusuario real: organizaciones, roles, auditoría consultable, cifrado en reposo, TLS.
- Cola externa (BullMQ/Redis) y varias instancias de API.
- Normativa argentina verificada como fuente aparte (leyes, no jurisprudencia inventada) con citas a texto oficial.
- Evaluación continua en CI con un modelo pequeño fijado.
- Proveedor externo **opcional** con consentimiento explícito por documento, nunca por defecto.
- Revisión de seguridad independiente y política de retención.
