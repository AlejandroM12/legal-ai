// Velocidad y memoria de cada modelo de chat con un prompt fijo de ~1.800 tokens (el tamaño de
// una consulta real con 5 fragmentos). Mide, sin pasar por la aplicación:
//   carga en frío, tiempo hasta el primer token (TTFT), velocidad de lectura del prompt
//   (prefill, tokens/s), velocidad de escritura (decode, tokens/s) y memoria de los modelos cargados.
//
//   node scripts/bench-models.mjs --models llama3.2:3b,qwen2.5:3b,gemma3:4b,llama3.1 --ctx 6144 --runs 3
//
// Cerrá otras aplicaciones antes: la CPU compartida altera los tiempos.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { freemem, totalmem } from "node:os";
import { join } from "node:path";
import { parseArgs, readEnv, root } from "./lib/ops.mjs";

const { flags } = parseArgs(process.argv.slice(2));
const models = String(flags.models ?? "llama3.1").split(",");
// --pairs "4096:3600,6144:6000": contexto:caracteres de evidencia (3, 5 y 8 fragmentos de ~1.200 son 3600, 6000 y 9600).
const pairs = flags.pairs
  ? String(flags.pairs).split(",").map((pair) => pair.split(":").map(Number))
  : String(flags.ctx ?? "6144").split(",").map((ctx) => [Number(ctx), 6000]);
const runs = Number(flags.runs ?? 3);
const threads = flags.threads ? Number(flags.threads) : undefined;
const base = String(flags.ollama ?? readEnv().OLLAMA_BASE_URL ?? "http://localhost:11434").replace(/\/$/, "");

const law = readFileSync(join(root, "apps/api/eval/corpus/public-src/ley-24240.txt"), "utf8");
const evidenceOf = (chars) => law.slice(law.indexOf("ARTICULO 1"), law.indexOf("ARTICULO 1") + chars);
const system =
  "Respondé en español, claro y breve. Usá únicamente los bloques de evidencia. Respondé solo con JSON: " +
  '{"answer":"respuesta","evidence":[{"block":1,"quote":"texto copiado literal"}],"abstained":false}';
const userFor = (chars) => "Pregunta:\n¿Qué es un consumidor o usuario según esta ley?\n\nContextos:\nBEGIN EVIDENCE_x 1\n" + evidenceOf(chars) + "\nEND EVIDENCE_x 1";

const post = (path, body) => fetch(base + path, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(900_000) });

function unload(model) {
  try {
    execFileSync("ollama", ["stop", model], { stdio: "ignore", shell: process.platform === "win32" });
  } catch {
    /* no estaba cargado */
  }
}

async function loadedMemory() {
  const { models: loaded = [] } = await (await fetch(base + "/api/ps")).json();
  return loaded.map((m) => ({ name: m.name, gb: +(m.size / 1024 ** 3).toFixed(2) }));
}

async function chatOnce(model, numCtx, chars) {
  const started = Date.now();
  const response = await post("/api/chat", {
    model,
    stream: true,
    format: "json",
    keep_alive: "10m",
    options: { num_ctx: numCtx, temperature: 0.1, num_predict: 160, ...(threads ? { num_thread: threads } : {}) },
    // El identificador al comienzo invalida el caché de prefijo de Ollama: cada corrida lee el prompt completo.
    messages: [{ role: "system", content: "[consulta " + Math.random().toString(36).slice(2) + "] " + system }, { role: "user", content: userFor(chars) }],
  });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let first = null;
  let last = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    pending += decoder.decode(value, { stream: true });
    let at = pending.indexOf("\n");
    while (at >= 0) {
      const line = pending.slice(0, at).trim();
      pending = pending.slice(at + 1);
      if (line) {
        const event = JSON.parse(line);
        if (first === null && event.message?.content) first = Date.now() - started;
        if (event.done) last = event;
      }
      at = pending.indexOf("\n");
    }
  }
  return {
    ttftS: first / 1000,
    totalS: (Date.now() - started) / 1000,
    promptTokens: last.prompt_eval_count,
    prefillTps: last.prompt_eval_count / (last.prompt_eval_duration / 1e9),
    outputTokens: last.eval_count,
    decodeTps: last.eval_count / (last.eval_duration / 1e9),
  };
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const rows = [];
for (const model of models) {
  for (const [numCtx, chars] of pairs) {
    unload(model);
    await new Promise((done) => setTimeout(done, 2500));
    const coldStarted = Date.now();
    await post("/api/generate", { model, prompt: "ok", stream: false, options: { num_ctx: numCtx, num_predict: 1 }, keep_alive: "10m" }).then((r) => r.json());
    const coldS = (Date.now() - coldStarted) / 1000;
    // Una corrida de descarte: con otras opciones (por ejemplo, hilos) Ollama recarga el modelo.
    await chatOnce(model, numCtx, chars);
    const samples = [];
    for (let i = 0; i < runs; i += 1) samples.push(await chatOnce(model, numCtx, chars));
    const memory = await loadedMemory();
    const row = {
      model,
      numCtx,
      evidenceChars: chars,
      threads: threads ?? "auto",
      coldLoadS: +coldS.toFixed(1),
      promptTokens: samples[0].promptTokens,
      ttftS: +median(samples.map((s) => s.ttftS)).toFixed(1),
      prefillTps: +median(samples.map((s) => s.prefillTps)).toFixed(0),
      decodeTps: +median(samples.map((s) => s.decodeTps)).toFixed(1),
      totalS: +median(samples.map((s) => s.totalS)).toFixed(1),
      modelRamGb: memory.find((m) => m.name.startsWith(model.split(":")[0]))?.gb ?? null,
      systemUsedGb: +((totalmem() - freemem()) / 1024 ** 3).toFixed(1),
    };
    rows.push(row);
    console.log(JSON.stringify(row));
  }
  unload(model);
}
mkdirSync(join(root, "apps/api/eval/corpus/results"), { recursive: true });
writeFileSync(join(root, "apps/api/eval/corpus/results/" + (flags.label ?? "models-speed") + ".json"), JSON.stringify({ date: new Date().toISOString(), runs, rows }, null, 2));
console.log("\n| modelo | ctx | carga en frío (s) | prompt (tok) | TTFT (s) | prefill (tok/s) | decode (tok/s) | total (s) | RAM del modelo (GB) |");
console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
for (const r of rows) console.log(`| ${r.model} | ${r.numCtx} | ${r.evidenceChars} | ${r.coldLoadS} | ${r.promptTokens} | ${r.ttftS} | ${r.prefillTps} | ${r.decodeTps} | ${r.totalS} | ${r.modelRamGb} |`);
