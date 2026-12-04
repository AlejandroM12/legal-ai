// Orquesta una corrida de benchmark: arranca la API compilada con una configuración
// (modelos, contexto, fragmentos...), contra una base y una colección aparte, mide el
// arranque en frío del modelo y ejecuta el evaluador. No toca la base ni los vectores en uso.
//
//   npm run build -w @legal-ai/api
//   node scripts/bench.mjs --label llama31-8b --split dev --every 2 \
//        --env CHAT_MODEL=llama3.1 --env EMBEDDING_MODEL=nomic-embed-text --env TOP_K=6
//
// Requiere la base legal_ai_eval (ver docs/evaluation/MODEL_BENCHMARK.md).
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs, readEnv, root } from "./lib/ops.mjs";

const raw = process.argv.slice(2);
const envOverrides = {};
const rest = [];
for (let i = 0; i < raw.length; i += 1) {
  if (raw[i] === "--env") {
    const [key, ...value] = raw[i + 1].split("=");
    envOverrides[key] = value.join("=");
    i += 1;
  } else rest.push(raw[i]);
}
const { flags } = parseArgs(rest);
const label = flags.label ?? "corrida";
const port = Number(flags.port ?? 3031);
const base = readEnv();
const profileSettings = flags.profile ? (JSON.parse(readFileSync(join(root, "apps", "api", "src", "common", "profile-presets.json"), "utf8"))[flags.profile]?.settings ?? {}) : {};
const chatModel = envOverrides.CHAT_MODEL ?? profileSettings.CHAT_MODEL ?? "llama3.1";
const embeddingModel = envOverrides.EMBEDDING_MODEL ?? profileSettings.EMBEDDING_MODEL ?? "nomic-embed-text";
const dims = envOverrides.EMBEDDING_DIMENSIONS ?? profileSettings.EMBEDDING_DIMENSIONS ?? (embeddingModel.includes("bge-m3") ? "1024" : "768");
const ollama = (base.OLLAMA_BASE_URL ?? "http://localhost:11434").replace(/\/$/, "");

const env = {
  ...process.env,
  ...base,
  NODE_ENV: "test",
  DISABLE_THROTTLE: "true",
  PORT: String(port),
  DATABASE_URL: "postgresql://legal:legal@localhost:5432/legal_ai_eval",
  QDRANT_URL: "http://localhost:6333",
  QDRANT_COLLECTION: `eval_${embeddingModel.replace(/[^a-z0-9]/gi, "_")}_${dims}_${Date.now().toString(36)}`,
  EMBEDDING_DIMENSIONS: dims,
  AI_PROVIDER: "ollama",
  OCR_LANG_PATH: join(root, "apps", "api", "ocr-data"),
  WEB_ORIGIN: "http://localhost:3000",
  ...envOverrides,
};
// --profile <nombre>: prueba el perfil de punta a punta. El .env del equipo no debe taparlo, así
// que se descartan las variables que el perfil define (salvo las pasadas con --env).
if (flags.profile) {
  const profiles = JSON.parse(readFileSync(join(root, "apps", "api", "src", "common", "profile-presets.json"), "utf8"));
  const wanted = profiles[flags.profile];
  if (!wanted) throw new Error(`Perfil desconocido: ${flags.profile}`);
  for (const key of Object.keys(wanted.settings)) if (!(key in envOverrides)) delete env[key];
  env.PROFILE = flags.profile;
}
const storage = mkdtempSync(join(tmpdir(), "legal-ai-bench-"));
env.STORAGE_DIR = storage;

const post = (path, body) =>
  fetch(`${ollama}${path}`, { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(600_000) }).then((r) => r.json());

async function coldStart() {
  // Descarga el modelo de memoria y mide cuánto tarda la primera respuesta, y la segunda.
  try {
    execFileSync("ollama", ["stop", chatModel], { stdio: "ignore", shell: process.platform === "win32" });
  } catch {
    /* no estaba cargado */
  }
  await new Promise((done) => setTimeout(done, 2000));
  const timed = async () => {
    const started = Date.now();
    await post("/api/generate", { model: chatModel, prompt: "Respondé solo: ok", stream: false, options: { num_predict: 4, num_ctx: Number(env.OLLAMA_NUM_CTX ?? profileSettings.OLLAMA_NUM_CTX ?? 6144) }, keep_alive: env.OLLAMA_KEEP_ALIVE ?? "10m" });
    return Date.now() - started;
  };
  const cold = await timed();
  const warm = await timed();
  return { coldStartMs: cold, warmFirstCallMs: warm };
}

const server = spawn(process.execPath, [join(root, "apps", "api", "dist", "main.js")], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
server.stdout.on("data", (chunk) => (log += chunk));
server.stderr.on("data", (chunk) => (log += chunk));

function unloadAll() {
  // Cada corrida deja la memoria libre para la siguiente: la RAM de este equipo es el límite.
  for (const model of [chatModel, embeddingModel]) {
    try {
      execFileSync("ollama", ["stop", model], { stdio: "ignore", shell: process.platform === "win32" });
    } catch {
      /* no estaba cargado */
    }
  }
}

async function stop() {
  unloadAll();
  try {
    execFileSync("taskkill", ["/F", "/T", "/PID", String(server.pid)], { stdio: "ignore" });
  } catch {
    server.kill("SIGTERM");
  }
  await new Promise((done) => setTimeout(done, 1500));
  rmSync(storage, { recursive: true, force: true });
}

try {
  let ready = false;
  for (let i = 0; i < 90 && !ready; i += 1) {
    ready = await fetch(`http://localhost:${port}/health/ready`).then((r) => r.ok, () => false);
    if (!ready) await new Promise((done) => setTimeout(done, 1000));
  }
  if (!ready) throw new Error(`La API no arrancó. Últimas líneas:\n${log.split("\n").slice(-15).join("\n")}`);

  const warmup = flags["skip-chat"] ? {} : await coldStart();
  console.log(`Config ${label}: chat=${chatModel} embeddings=${embeddingModel} (${dims}d) num_ctx=${env.OLLAMA_NUM_CTX ?? profileSettings.OLLAMA_NUM_CTX ?? "6144"} top_k=${env.TOP_K ?? profileSettings.TOP_K ?? "6"} chunk=${env.CHUNK_SIZE ?? "def"}`);
  console.log(`  arranque en frío: ${warmup.coldStartMs ?? "-"} ms, segunda llamada: ${warmup.warmFirstCallMs ?? "-"} ms`);

  const config = JSON.stringify({ profile: flags.profile ?? null, chatModel, embeddingModel, dims, ...Object.fromEntries(Object.entries(envOverrides).filter(([k]) => !["CHAT_MODEL", "EMBEDDING_MODEL"].includes(k))), ...warmup });
  const args = ["run", "eval:corpus-run", "-w", "@legal-ai/api", "--", "--label", label, "--api", `http://localhost:${port}`, "--split", flags.split ?? "dev", "--every", String(flags.every ?? 1)];
  if (flags["skip-chat"]) args.push("--skip-chat");
  if (flags.analysis) args.push("--analysis");
  if (flags.ks) args.push("--ks", String(flags.ks));
  const runner = spawn("npm", args, { cwd: root, stdio: "inherit", shell: process.platform === "win32", env: { ...process.env, EVAL_CONFIG: config } });
  const code = await new Promise((done) => runner.on("close", done));
  process.exitCode = code ?? 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await stop();
}
