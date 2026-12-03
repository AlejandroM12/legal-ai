# Decisiones

## Ollama en el host

La inferencia local no entra en Compose. El contenedor de la API la alcanza por `host.docker.internal`. Así el modelo usa la CPU o la GPU de la máquina sin duplicar el runtime dentro de Docker.

## Qdrant y PostgreSQL

PostgreSQL guarda el documento, el texto por página y el chunk. Qdrant guarda el vector y el filtro `user_id`. Son dos stores porque la búsqueda por significado no es una consulta SQL.

## Sin LangChain

El agente es un loop con tool calling nativo y un tope de iteraciones. El runtime queda a la vista. Un framework entra si el estado del agente lo pide.

## Chunks por cláusula

Antes: ventana fija de 1200 caracteres. Una ventana contenía hasta tres cláusulas y el modelo citaba la página equivocada. Ahora una cláusula o artículo es un fragmento; las unidades largas se parten por oraciones con solapamiento, y un título suelto se pega al párrafo siguiente. Cada bloque lleva el título del documento como contexto. Medido en `evaluation/RAG_EVALUATION.md`.

## JWT y localStorage

El token vive en `localStorage` porque la app es local y el cliente es un Bearer simple. En un despliegue público el access token iría en memoria y el refresh en una cookie HttpOnly.

## Ingesta en el proceso de la API

No hay una cola externa: una cola en memoria procesa un PDF a la vez (el OCR y los embeddings compiten por la CPU). La reindexación sube vectores nuevos, cambia PostgreSQL en una transacción y borra los viejos, así un fallo no deja el documento sin índice. Al arrancar se retoman los documentos trabados. Una cola externa entra cuando haya más de una instancia.

## Mock en CI

Los tests usan `AI_PROVIDER=mock` y `VECTOR_STORE=memory`. El workflow no descarga un modelo.

## Citas verificadas por el sistema

El modelo no decide qué es una cita: copia una frase y la API comprueba que exista en el bloque indicado, ignorando mayúsculas, tildes y puntuación pero no palabras. Es más estricto que confiar en el número de bloque (que dejaba pasar una página equivocada) y más barato que un segundo modelo verificador.

## Búsqueda híbrida

Un embedding multilingüe pequeño diluye términos exactos (artículos, montos). PostgreSQL ya está en el stack, así que el texto completo no suma servicios. Fusión por rango (RRF) para no mezclar escalas. Reranking: no se agregó porque no se observaron fallos de orden.
