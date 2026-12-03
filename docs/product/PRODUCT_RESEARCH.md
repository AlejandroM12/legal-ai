# Investigación de producto

Fecha: 2026-12-03. Método: búsquedas web sobre la documentación pública de cada producto. No se usaron las herramientas comerciales (Harvey y CoCounsel no tienen acceso abierto), así que lo que sigue describe lo que sus propios fabricantes publican, no resultados de pruebas propias. Ningún diseño visual ni función se copió: se tomaron los patrones de interacción que ayudan a verificar una respuesta.

## Qué hace cada referente

| Producto | Interacción con documentos | Citas | Fuente |
| --- | --- | --- | --- |
| Google NotebookLM | Cuadernos con varias fuentes; chat sobre ellas | Marcadores numerados en la respuesta. Al pasar el cursor se ve el pasaje citado; al hacer clic se abre la fuente y se desplaza al lugar de la cita. Copiar la respuesta pierde las citas. | [Ayuda de NotebookLM](https://support.google.com/notebooklm/answer/14276569?hl=en), [novedades](https://blog.google/innovation-and-ai/products/notebooklm-goes-global-support-for-websites-slides-fact-check/) |
| Adobe Acrobat AI Assistant | Asistente dentro del visor de Acrobat; espacios con varios archivos | Citas clicables con título, sección y página; con varias citas se abre una lista de referencias y se salta a la sección. | [Ayuda de Adobe](https://helpx.adobe.com/sg/acrobat/desktop/explore-pdf-spaces/view-citations.html) |
| Harvey | Asistente y flujos para estudios jurídicos | Cada respuesta con fuentes; herramienta de verificación de citas, citas textuales y citas con página (pin cites) sobre documentos terminados. | [Blog de Harvey](https://www.harvey.ai/blog/how-harvey-is-building-reviews-and-verification) |
| CoCounsel (Thomson Reuters) | Investigación y revisión jurídica | Toda respuesta incluye citas y fuentes "para que el abogado valide antes de firmar". | [Thomson Reuters](https://legal.thomsonreuters.com/blog/beyond-chatbots-how-cocounsel-legal-delivers-ai-legal-research-you-can-trust/) |
| AnythingLLM | Espacios de trabajo con documentos e historial propios; local | Citas que apuntan al archivo de origen | [Guía](https://betterstack.com/community/guides/ai/anythingllm-local-llm/) |
| Open WebUI | Chats, carpetas y bases de conocimiento; búsqueda híbrida y reranking configurables | No se encontró una descripción fiable de cómo muestra las citas | [Comparativa del propio proyecto](https://docs.openwebui.com/alternatives/anythingllm/) |
| ChatPDF | No se revisó en esta investigación | — | — |

Limitación: casi todo es documentación o blogs de los fabricantes. No se verificó de forma independiente la calidad de sus citas.

## Patrones que se adoptaron

1. **Clic en la cita lleva a la fuente sin salir del chat** (NotebookLM, Acrobat). Implementado: panel derecho con el PDF y el texto indexado de esa página, con la frase resaltada.
2. **La cita muestra documento, página y sección** (Acrobat). Implementado, y además distingue la página física de la numeración impresa.
3. **Verificación como función central, no decorativa** (Harvey, CoCounsel). Más allá de lo que publican: la API rechaza cualquier cita cuya frase no exista en el fragmento recuperado.
4. **Espacios de trabajo con historial propio** (AnythingLLM). Implementado como expedientes.

## Dónde Legal AI puede diferenciarse

| Oportunidad | Estado | Cómo |
| --- | --- | --- |
| Privacidad verificable | Implementado | Ollama local; pantalla de configuración que dice si la inferencia es local; puertos solo en localhost; OCR sin CDN. Ver `docs/security/SECURITY_REVIEW.md`. |
| Citas comprobadas por el sistema, no por el modelo | Implementado | Cita textual verificada contra el fragmento; números de la respuesta contrastados con las citas; abstención si no hay respaldo. |
| Documentos en español y argentinos | Parcial | Chunking por cláusula (PRIMERA, CLÁUSULA, ARTÍCULO), búsqueda de texto con diccionario `spanish` sin tildes, OCR `spa`. Sin corpus normativo argentino. |
| Defensa explícita contra inyección de instrucciones en el PDF | Implementado (heurística) | Se omiten del prompt las oraciones que parecen órdenes y se avisa al usuario. |
| Funcionar en un equipo modesto sin GPU | Implementado y medido | Modelo 8B cuantizado, cola de una pregunta a la vez, contexto acotado. 15 a 60 s por respuesta. |
| Distinguir texto del documento de interpretación del modelo | Implementado | La cita va entre comillas y la respuesta se rotula "Respuesta del modelo". |

Lo que no se hizo a propósito: generación de audio o resúmenes tipo podcast, redacción de escritos, búsqueda de jurisprudencia. No aportan a la confianza en las citas, y la jurisprudencia exigiría un corpus externo verificado.

## Roadmap priorizado

Ver `docs/ROADMAP.md`.
