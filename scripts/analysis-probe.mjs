// Compara los puntos que devuelve una herramienta de análisis con distintos modelos de chat.
//   node scripts/analysis-probe.mjs --tool dates --file apps/api/eval/corpus/pdf/locacion-vivienda-a.pdf --models qwen2.5:7b,llama3.1
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { parseArgs, readEnv, root } from "./lib/ops.mjs";

const { flags } = parseArgs(process.argv.slice(2));
const tool = flags.tool ?? "dates";
const file = flags.file;
const models = String(flags.models ?? "qwen2.5:7b").split(",");
const port = 3033;
for (const model of models) {
  const env = {
    ...process.env, ...readEnv(), NODE_ENV: "test", DISABLE_THROTTLE: "true", PORT: String(port),
    DATABASE_URL: "postgresql://legal:legal@localhost:5432/legal_ai_eval", QDRANT_URL: "http://localhost:6333",
    QDRANT_COLLECTION: "probe_" + Date.now().toString(36), AI_PROVIDER: "ollama", CHAT_MODEL: model,
    EMBEDDING_MODEL: "bge-m3", EMBEDDING_DIMENSIONS: "1024", EMBEDDING_QUERY_PREFIX: "", EMBEDDING_DOCUMENT_PREFIX: "",
    OCR_LANG_PATH: join(root, "apps/api/ocr-data"), STORAGE_DIR: mkdtempSync(join(tmpdir(), "probe-")),
  };
  const server = spawn(process.execPath, [join(root, "apps/api/dist/main.js")], { cwd: root, env, stdio: "ignore" });
  const api = `http://localhost:${port}`;
  try {
    for (let i = 0; i < 90 && !(await fetch(api + "/health/ready").then((r) => r.ok, () => false)); i += 1) await new Promise((d) => setTimeout(d, 1000));
    const call = async (path, init = {}, token) => {
      const headers = new Headers(init.headers);
      if (token) headers.set("authorization", "Bearer " + token);
      if (typeof init.body === "string") headers.set("content-type", "application/json");
      const r = await fetch(api + path, { ...init, headers, signal: AbortSignal.timeout(900_000) });
      if (!r.ok) throw new Error(path + " " + r.status + " " + (await r.text()));
      return r.json();
    };
    const { accessToken } = await call("/auth/register", { method: "POST", headers: { "x-auth-mode": "bearer" }, body: JSON.stringify({ email: `probe_${Date.now()}@example.com`, password: "Probe-Passw0rd!" }) });
    const form = new FormData();
    form.append("file", new Blob([readFileSync(file)], { type: "application/pdf" }), basename(file));
    const doc = await call("/documents", { method: "POST", body: form }, accessToken);
    while ((await call("/documents/" + doc.id, {}, accessToken)).status !== "PROCESSED") await new Promise((d) => setTimeout(d, 500));
    const started = Date.now();
    const result = await call("/analysis", { method: "POST", body: JSON.stringify({ tool, documentIds: [doc.id] }) }, accessToken);
    console.log(`\n== ${model} · ${tool} · ${Math.round((Date.now() - started) / 1000)} s · ${result.items.length} puntos (descartados ${result.dropped})`);
    for (const item of result.items) console.log(`  - ${item.label}: ${String(item.detail).slice(0, 110)}`);
  } finally {
    try { execFileSync("taskkill", ["/F", "/T", "/PID", String(server.pid)], { stdio: "ignore" }); } catch { server.kill(); }
    await new Promise((d) => setTimeout(d, 1500));
    rmSync(env.STORAGE_DIR, { recursive: true, force: true });
    for (const m of [model, "bge-m3"]) { try { execFileSync("ollama", ["stop", m], { stdio: "ignore", shell: true }); } catch {} }
  }
}
