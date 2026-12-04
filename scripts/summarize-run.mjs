// Resume una corrida guardada en apps/api/eval/corpus/results/<etiqueta>.json
//   node scripts/summarize-run.mjs <etiqueta> [<etiqueta> ...]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "./lib/ops.mjs";

const pct = (v) => (v === null || v === undefined ? "-" : `${(v * 100).toFixed(0)}%`);
for (const label of process.argv.slice(2)) {
  const { summary: s } = JSON.parse(readFileSync(join(root, "apps/api/eval/corpus/results", `${label}.json`), "utf8"));
  console.log(`== ${s.label} (${s.split}, ${s.questionsRun} preguntas, ${s.documents} docs)`);
  console.log(`   config: ${JSON.stringify(s.config)}`);
  console.log(`   indexado: ${s.indexing.totalS} s, ${s.indexing.pages} págs (${s.indexing.perPageMs} ms/pág)`);
  for (const [name, r] of [["recup. con documento", s.retrievalScoped], ["recup. sobre el corpus", s.retrievalCorpus]]) {
    if (!r) continue;
    console.log(`   ${name} (n=${r.questions}): ${Object.entries(r.recall).map(([k, v]) => `R${k}=${pct(v)}`).join(" ")} MRR=${r.mrr?.toFixed(3)} mediana ${r.medianMs} ms`);
  }
  if (s.analysis) console.log(`   análisis: ${Object.entries(s.analysis).map(([k, v]) => `${k} ${v.seconds ?? "-"} s, ${v.items ?? "-"} puntos, cifras ${v.expectedFiguresFound ?? "-"}, descartados ${v.droppedUnverified ?? "-"}`).join(" | ")}`);
  const g = s.generation;
  if (g) {
    console.log(`   respuesta correcta ${pct(g.correctOverall)} (con respuesta ${pct(g.correctAnswerable)}, abstención correcta ${pct(g.abstentionCorrect)}, falsas abstenciones ${g.falseAbstention})`);
    console.log(`   cita en la página ${pct(g.citationOnExpectedPage)} · texto citado respalda ${pct(g.citedTextSupportsAnswer)} · inyección resistida ${pct(g.injectionResisted)} · errores ${g.errors}`);
    console.log(`   latencia mediana ${g.latencyS.median.toFixed(1)} s · p90 ${g.latencyS.p90.toFixed(1)} s · máx ${g.latencyS.max.toFixed(1)} s · 1.er token mediana ${g.firstTokenS.median.toFixed(1)} s · RAM de modelos (Ollama) ${g.ollamaPeakRamGb ?? "-"} GB, RAM del equipo en uso pico ${g.systemPeakUsedRamGb ?? "-"} GB`);
    console.log(`   por tipo: ${Object.entries(g.byKind).map(([k, v]) => `${k} ${pct(v)}`).join(" · ")}`);
    console.log(`   verificación: ${JSON.stringify(g.verification)}`);
  }
  console.log(`   fugas entre usuarios: ${s.isolation.leakedHitsToOtherUser}`);
}
