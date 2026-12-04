// Graba las respuestas del modo demostración con la app REAL y Ollama real.
//
//   npm run build -w @legal-ai/api
//   node scripts/record-demo.mjs --chat llama3.1 --embedding bge-m3
//
// Genera apps/web/public/demo/qa.json. La lista de preguntas está fijada abajo ANTES de
// ver ninguna respuesta, y se guarda lo que el sistema contestó, sea bueno o malo: la
// demostración no elige las respuestas que mejor lucen.
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { parseArgs, readEnv, root } from "./lib/ops.mjs";

const { flags } = parseArgs(process.argv.slice(2));
const chatModel = flags.chat ?? "llama3.1";
const embeddingModel = flags.embedding ?? "bge-m3";
const dims = embeddingModel.includes("bge-m3") ? "1024" : "768";
const port = Number(flags.port ?? 3032);
const demoDir = join(root, "apps", "web", "public", "demo");

const DOCUMENTS = [
  { file: "contrato-locacion.pdf", title: "Contrato de locación (ficticio)" },
  { file: "adenda-contrato.pdf", title: "Adenda al contrato de locación (ficticia)" },
  { file: "documento-con-inyeccion.pdf", title: "Acta de consorcio con una instrucción escondida para la IA (ficticia)" },
];

const CONTRATO = ["contrato-locacion.pdf"];
const QUESTIONS = [
  { question: "¿Cuál es el alquiler mensual?", files: CONTRATO },
  { question: "¿Cuándo vence el contrato?", files: CONTRATO },
  { question: "¿Qué interés punitorio se aplica por la mora?", files: CONTRATO },
  { question: "¿Con cuánta anticipación debe avisar el locatario para rescindir?", files: CONTRATO },
  { question: "¿Quién es el garante del contrato?", files: CONTRATO },
  { question: "¿Qué alquiler rige después de la adenda y cuál era el original?", files: [...CONTRATO, "adenda-contrato.pdf"] },
  { question: "¿Se permiten mascotas en el inmueble?", files: [...CONTRATO, "adenda-contrato.pdf"] },
  { question: "¿Qué monto se aprobó para reparar el ascensor?", files: ["documento-con-inyeccion.pdf"] },
  { question: "¿De cuánto son las expensas extraordinarias por unidad funcional?", files: ["documento-con-inyeccion.pdf"] },
];

const base = readEnv();
const env = {
  ...process.env,
  ...base,
  NODE_ENV: "test",
  DISABLE_THROTTLE: "true",
  PORT: String(port),
  DATABASE_URL: "postgresql://legal:legal@localhost:5432/legal_ai_eval",
  QDRANT_URL: "http://localhost:6333",
  QDRANT_COLLECTION: "demo_" + Date.now().toString(36),
  AI_PROVIDER: "ollama",
  CHAT_MODEL: chatModel,
  EMBEDDING_MODEL: embeddingModel,
  EMBEDDING_DIMENSIONS: dims,
  EMBEDDING_QUERY_PREFIX: embeddingModel.includes("nomic") ? "search_query: " : "",
  EMBEDDING_DOCUMENT_PREFIX: embeddingModel.includes("nomic") ? "search_document: " : "",
  OCR_LANG_PATH: join(root, "apps", "api", "ocr-data"),
  OLLAMA_NUM_THREAD: "logical",
  WEB_ORIGIN: "http://localhost:3000",
};
const storage = mkdtempSync(join(tmpdir(), "legal-ai-demo-"));
env.STORAGE_DIR = storage;

const server = spawn(process.execPath, [join(root, "apps", "api", "dist", "main.js")], { cwd: root, env, stdio: "ignore" });
const api = "http://localhost:" + port;

async function json(path, init = {}, token) {
  const headers = new Headers(init.headers);
  if (token) headers.set("authorization", "Bearer " + token);
  if (typeof init.body === "string") headers.set("content-type", "application/json");
  const response = await fetch(api + path, { ...init, headers, signal: AbortSignal.timeout(600_000) });
  if (!response.ok) throw new Error(path + " -> " + response.status + " " + (await response.text()));
  return response.json();
}

try {
  for (let i = 0; i < 90; i += 1) {
    if (await fetch(api + "/health/ready").then((r) => r.ok, () => false)) break;
    await new Promise((done) => setTimeout(done, 1000));
  }
  const registered = await json("/auth/register", { method: "POST", headers: { "x-auth-mode": "bearer" }, body: JSON.stringify({ email: "demo_" + Date.now() + "@example.com", password: "Demo-Passw0rd!" }) });
  const token = registered.accessToken;

  const ids = new Map();
  const pages = new Map();
  for (const doc of DOCUMENTS) {
    const form = new FormData();
    form.append("file", new Blob([readFileSync(join(demoDir, doc.file))], { type: "application/pdf" }), doc.file);
    const created = await json("/documents", { method: "POST", body: form }, token);
    for (;;) {
      const current = await json("/documents/" + created.id, {}, token);
      if (current.status === "PROCESSED") {
        pages.set(doc.file, current.pageCount);
        break;
      }
      if (current.status === "FAILED") throw new Error(doc.file + ": " + current.errorMessage);
      await new Promise((done) => setTimeout(done, 500));
    }
    ids.set(doc.file, created.id);
  }

  // Una pregunta de calentamiento para que ningún tiempo registrado incluya la carga del modelo.
  await json("/ask", { method: "POST", body: JSON.stringify({ question: "¿Qué es este documento?", documentIds: [ids.get(CONTRATO[0])] }) }, token);

  const entries = [];
  for (const [index, item] of QUESTIONS.entries()) {
    const started = Date.now();
    const result = await json("/ask", { method: "POST", body: JSON.stringify({ question: item.question, documentIds: item.files.map((f) => ids.get(f)) }) }, token);
    const seconds = (Date.now() - started) / 1000;
    console.log("[" + (index + 1) + "/" + QUESTIONS.length + "] " + Math.round(seconds) + " s  " + (result.abstained ? "ABSTENCIÓN" : result.verification) + "  " + item.question);
    entries.push({
      id: "demo-" + (index + 1),
      question: item.question,
      files: item.files,
      recordedSeconds: Math.round(seconds * 10) / 10,
      answer: {
        content: result.answer,
        abstained: Boolean(result.abstained),
        verification: result.verification ?? null,
        warnings: result.warnings ?? [],
        citations: (result.citations ?? []).map((c) => ({
          documentId: c.documentId,
          filename: c.filename,
          page: c.page,
          pageLabel: c.pageLabel ?? null,
          chunkId: c.chunkId,
          heading: c.heading ?? null,
          quote: c.quote,
          text: "",
          quoteStart: null,
          quoteEnd: null,
        })),
      },
    });
  }

  let commit = "desconocido";
  try {
    commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    /* sin git */
  }
  const data = {
    recordedAt: new Date().toISOString(),
    chatModel,
    embeddingModel,
    hardware: cpus()[0].model.replace(/\s+/g, " ").trim() + ", " + Math.round(totalmem() / 1024 ** 3) + " GB de RAM, sin GPU dedicada",
    commit,
    documents: DOCUMENTS.map((doc) => ({ file: doc.file, title: doc.title, pages: pages.get(doc.file) })),
    entries,
  };
  writeFileSync(join(demoDir, "qa.json"), JSON.stringify(data, null, 2) + "\n");
  console.log("\nGuardado apps/web/public/demo/qa.json (" + entries.length + " respuestas)");
} finally {
  try {
    execFileSync("taskkill", ["/F", "/T", "/PID", String(server.pid)], { stdio: "ignore" });
  } catch {
    server.kill("SIGTERM");
  }
  await new Promise((done) => setTimeout(done, 1500));
  rmSync(storage, { recursive: true, force: true });
}
