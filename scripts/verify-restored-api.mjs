// Prueba funcional de un entorno restaurado: la API tiene que servir un PDF
// restaurado y responder una pregunta con citas desde los vectores restaurados.
//
//   node scripts/verify-restored-api.mjs --api http://localhost:3021 --pg-container legal-ai-restore-pg
//
// Firma un token con el JWT_SECRET local para un usuario que tenga un documento
// procesado con su PDF presente. Úsalo SOLO contra una copia restaurada.
import { createRequire } from "node:module";
import { capture, parseArgs, readEnv, root } from "./lib/ops.mjs";
import { join } from "node:path";

const require = createRequire(join(root, "apps", "api", "package.json"));
const jwt = require("jsonwebtoken");
const { flags } = parseArgs(process.argv.slice(2));
const api = (flags.api ?? "http://localhost:3021").replace(/\/$/, "");
const container = flags["pg-container"] ?? "legal-ai-restore-pg";
const secret = readEnv().JWT_SECRET;
if (!secret) throw new Error("Falta JWT_SECRET en .env");

const rows = capture("docker", [
  "exec", container, "psql", "-U", "legal", "-d", "legal_ai", "-tAF", "|", "-c",
  "select u.id, u.email, d.id, d.filename from documents d join users u on u.id=d.user_id where d.status='PROCESSED' and d.embedding_model is not null order by d.created_at desc",
]).split(/\r?\n/).filter(Boolean).map((line) => line.split("|"));

let failures = 0;
const check = (label, ok, detail = "") => {
  if (!ok) failures += 1;
  console.log(`  ${ok ? "ok   " : "FALLA"} ${label}${detail ? ` (${detail})` : ""}`);
};

for (const [userId, email, documentId, filename] of rows) {
  const token = jwt.sign({ sub: userId, email }, secret, { expiresIn: "10m" });
  const headers = { authorization: `Bearer ${token}` };
  const file = await fetch(`${api}/documents/${documentId}/file`, { headers });
  if (!file.ok) continue; // documento sin PDF en el origen (resto de pruebas)
  const bytes = Buffer.from(await file.arrayBuffer());
  console.log(`Usuario restaurado con documento «${filename}»`);
  check("la API sirve el PDF restaurado", bytes.subarray(0, 5).toString() === "%PDF-", `${bytes.length} bytes`);
  const me = await fetch(`${api}/auth/me`, { headers });
  check("el usuario restaurado se autentica", me.ok);
  const started = Date.now();
  const answer = await fetch(`${api}/ask`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ question: "¿De qué trata este documento?", documentIds: [documentId] }),
    signal: AbortSignal.timeout(300_000),
  });
  const body = await answer.json();
  check("responde usando los vectores restaurados", answer.ok && body.citations?.length > 0, `${body.citations?.length ?? 0} cita(s), ${Math.round((Date.now() - started) / 1000)} s`);
  if (body.citations?.[0]) console.log(`  cita: «${body.citations[0].quote.slice(0, 120)}» (pág. ${body.citations[0].page})`);
  process.exit(failures === 0 ? 0 : 1);
}
console.error("No encontré un usuario restaurado con un documento procesado y su PDF.");
process.exit(1);
