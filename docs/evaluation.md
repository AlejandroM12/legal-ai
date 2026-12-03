# Evaluación

Método, resultados y límites: [`evaluation/RAG_EVALUATION.md`](evaluation/RAG_EVALUATION.md). El evaluador real es `apps/api/eval/live-eval.ts` (`npm run eval:live`).

Los specs `apps/api/src/eval/*.spec.ts` siguen corriendo en CI, pero usan embeddings por hash y un corpus de frases cortas: comprueban que el recuperador en memoria no empeora, **no** miden la calidad del pipeline real. `grounding.spec.ts` prueba la verificación de citas.
