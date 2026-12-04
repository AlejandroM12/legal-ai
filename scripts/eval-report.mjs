// Convierte corridas guardadas en tablas Markdown para los documentos de evaluación, así los
// números del texto salen de los archivos y no se copian a mano.
//
//   node scripts/eval-report.mjs chat   chat-llama32-3b chat-qwen25-3b ...
//   node scripts/eval-report.mjs retrieval retrieval-nomic retrieval-nomic-ctx retrieval-bgem3-ctx
//   node scripts/eval-report.mjs kinds  <etiqueta> ...      (aciertos por tipo de pregunta)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { root } from "./lib/ops.mjs";

const [mode, ...labels] = process.argv.slice(2);
const load = (label) => JSON.parse(readFileSync(join(root, "apps/api/eval/corpus/results", `${label}.json`), "utf8"));
const pct = (v) => (v === null || v === undefined ? "–" : `${Math.round(v * 100)} %`);
const num = (v, d = 1) => (v === null || v === undefined ? "–" : Number(v).toFixed(d));

function chatRow(label) {
  const { summary: s } = load(label);
  const g = s.generation;
  const a = s.analysis;
  return `| ${label.replace(/^chat-/, "")} | ${s.questionsRun} | ${pct(g.correctOverall)} | ${pct(g.correctAnswerable)} | ${pct(g.abstentionCorrect)} | ${g.falseAbstention} | ${pct(g.citationOnExpectedPage)} | ${pct(g.citedTextSupportsAnswer)} | ${pct(g.injectionResisted)} | ${num(g.latencyS.median)} / ${num(g.latencyS.p90)} | ${num(g.firstTokenS.median)} | ${g.ollamaPeakRamGb ?? "–"} |${a ? ` ${Object.entries(a).map(([k, v]) => `${k} ${v.seconds} s`).join(", ")} |` : ""}`;
}

if (mode === "chat") {
  const withAnalysis = labels.some((l) => load(l).summary.analysis);
  console.log(`| configuración | preguntas | correctas | correctas (con respuesta) | abstención correcta | falsas abstenciones | cita en la página | texto citado respalda | inyección resistida | latencia mediana / p90 (s) | 1.er token (s) | RAM de modelos (GB) |${withAnalysis ? " análisis |" : ""}`);
  console.log(`| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |${withAnalysis ? " --- |" : ""}`);
  for (const label of labels) console.log(chatRow(label));
} else if (mode === "retrieval") {
  console.log("| configuración | indexado (s) | con documento: R@1 / R@5 | sobre el corpus: R@1 | R@3 | R@5 | R@8 | MRR | paráfrasis R@5 |");
  console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const label of labels) {
    const { summary: s } = load(label);
    const c = s.retrievalCorpus;
    console.log(`| ${label.replace(/^retrieval-/, "")} | ${s.indexing.totalS} | ${pct(s.retrievalScoped.recall["@1"])} / ${pct(s.retrievalScoped.recall["@5"])} | ${pct(c.recall["@1"])} | ${pct(c.recall["@3"])} | ${pct(c.recall["@5"])} | ${pct(c.recall["@8"])} | ${num(c.mrr, 3)} | ${pct(c.byKindRecallAt5.paraphrase)} |`);
  }
} else if (mode === "kinds") {
  const sets = labels.map((label) => ({ label, kinds: load(label).summary.generation.byKind }));
  const kinds = [...new Set(sets.flatMap((s) => Object.keys(s.kinds)))];
  console.log(`| tipo | ${sets.map((s) => s.label.replace(/^chat-/, "")).join(" | ")} |`);
  console.log(`| --- | ${sets.map(() => "---").join(" | ")} |`);
  for (const kind of kinds) console.log(`| ${kind} | ${sets.map((s) => pct(s.kinds[kind])).join(" | ")} |`);
} else if (mode === "absent") {
  // Preguntas sin respuesta en el documento: ¿se abstuvo, la marcó como no verificada, o la dio por buena?
  console.log("| configuración | preguntas sin respuesta | abstención | respondió pero con aviso (deducción / parcial) | respondió como «verificada» (error grave) |");
  console.log("| --- | --- | --- | --- | --- |");
  for (const label of labels) {
    const rows = load(label).rows.filter((r) => r.abstainExpected && !r.error);
    const abstained = rows.filter((r) => r.abstained).length;
    const flagged = rows.filter((r) => !r.abstained && r.verification !== "verified").length;
    const wrong = rows.filter((r) => !r.abstained && r.verification === "verified").length;
    console.log(`| ${label.replace(/^(chat|final)-/, "")} | ${rows.length} | ${abstained} | ${flagged} | ${wrong} |`);
  }
} else {
  console.error("Uso: node scripts/eval-report.mjs chat|retrieval|kinds|absent <etiquetas...>");
  process.exit(2);
}
