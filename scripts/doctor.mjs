// Comprueba los requisitos para correr LegalAI. Solo lee: no instala ni cambia nada.
//   npm run doctor
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { freemem, totalmem } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

process.noDeprecation = true;
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let failed = 0;
let warned = 0;

const ok = (text) => console.log(`  ok    ${text}`);
const warn = (text, hint) => {
  warned += 1;
  console.log(`  aviso ${text}${hint ? `\n        -> ${hint}` : ""}`);
};
const fail = (text, hint) => {
  failed += 1;
  console.log(`  FALTA ${text}${hint ? `\n        -> ${hint}` : ""}`);
};

function run(command, args) {
  try {
    return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 8000, shell: process.platform === "win32" }).trim();
  } catch {
    return null;
  }
}

function readEnv() {
  const file = join(root, ".env");
  if (!existsSync(file)) return null;
  const values = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

async function reachable(url, ms = 3000) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(ms) });
    return response;
  } catch {
    return null;
  }
}

console.log("LegalAI: comprobación de requisitos\n");

console.log("Herramientas");
const major = Number(process.versions.node.split(".")[0]);
major >= 22 ? ok(`Node.js ${process.versions.node}`) : fail(`Node.js ${process.versions.node} (se necesita 22 o superior)`, "https://nodejs.org");
const npm = run("npm", ["--version"]);
npm ? ok(`npm ${npm}`) : fail("npm");
const docker = run("docker", ["--version"]);
docker ? ok(docker) : fail("Docker", "Instalá Docker Desktop (PostgreSQL y Qdrant corren en contenedores)");
if (docker && run("docker", ["info", "--format", "{{.ServerVersion}}"]) === null) {
  warn("Docker está instalado pero no responde", "Abrí Docker Desktop y esperá a que diga que está corriendo");
}

console.log("\nConfiguración");
const env = readEnv();
if (!env) {
  fail("No existe .env", "Copiá .env.example a .env (Windows: copy .env.example .env) y definí JWT_SECRET");
} else {
  ok(".env encontrado");
  if (!env.JWT_SECRET || env.JWT_SECRET === "change-me-in-local-env") {
    fail("JWT_SECRET sin definir", 'Generá uno con: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
  } else ok("JWT_SECRET definido");
}
if (!existsSync(join(root, "node_modules"))) warn("Dependencias sin instalar", "npm install");
else ok("Dependencias instaladas");

console.log("\nServicios locales");
const ollamaUrl = (env?.OLLAMA_BASE_URL ?? "http://localhost:11434").replace(/\/$/, "");
const tags = await reachable(`${ollamaUrl}/api/tags`);
if (!tags?.ok) {
  fail(`Ollama no responde en ${ollamaUrl}`, "Instalalo desde https://ollama.com y abrilo");
} else {
  const { models = [] } = await tags.json();
  const names = models.map((model) => model.name);
  ok(`Ollama responde (${names.length} modelo(s))`);
  // Perfil: sus valores se aplican a lo que el .env no define (ver apps/api/src/common/profile-presets.json).
  const presets = JSON.parse(readFileSync(join(root, "apps", "api", "src", "common", "profile-presets.json"), "utf8"));
  const profileName = presets[env?.PROFILE ?? process.env.PROFILE] ? (env?.PROFILE ?? process.env.PROFILE) : "equilibrado";
  const preset = presets[profileName].settings;
  ok(`perfil «${presets[profileName].label}»${presets[profileName].experimental ? " (experimental)" : ""}`);
  for (const wanted of [env?.CHAT_MODEL ?? preset.CHAT_MODEL, env?.EMBEDDING_MODEL ?? preset.EMBEDDING_MODEL]) {
    const present = names.some((name) => name === wanted || name === `${wanted}:latest`);
    present ? ok(`modelo ${wanted}`) : fail(`modelo ${wanted}`, `ollama pull ${wanted}`);
  }
}
const qdrant = await reachable(`${env?.QDRANT_URL ?? "http://localhost:6333"}/collections`);
qdrant ? ok("Qdrant responde") : warn("Qdrant no responde", "docker compose up postgres qdrant -d");
const api = await reachable(`http://localhost:${env?.PORT ?? 3001}/health/ready`);
api?.ok ? ok("API responde") : warn("La API no está corriendo", "npm run dev:api (o docker compose up -d)");

console.log("\nEquipo");
const totalGb = totalmem() / 1024 ** 3;
totalGb >= 12 ? ok(`RAM ${totalGb.toFixed(1)} GB`) : warn(`RAM ${totalGb.toFixed(1)} GB`, "Con menos de 12 GB usá un modelo de 3B (CHAT_MODEL=llama3.2:3b)");
if (freemem() / 1024 ** 3 < 3) warn(`Memoria libre ${(freemem() / 1024 ** 3).toFixed(1)} GB`, "Cerrá aplicaciones: el modelo de 8B necesita unos 5 GB");
existsSync(join(root, "apps", "api", "ocr-data", "spa.traineddata"))
  ? ok("Datos de OCR en español")
  : warn("Sin datos de OCR", "npm run ocr:setup (solo hace falta para PDF escaneados)");

console.log(`\n${failed === 0 ? "Listo para arrancar." : `Hay ${failed} requisito(s) pendiente(s).`}${warned ? ` ${warned} aviso(s).` : ""}`);
process.exitCode = failed === 0 ? 0 : 1;
