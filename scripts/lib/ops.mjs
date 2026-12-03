// Utilidades comunes de los scripts de backup y restauración. Solo usan Node,
// docker y tar (incluido en Windows 10+, Linux y macOS): sin servicios externos.
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, createReadStream, existsSync, openSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function parseArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) flags[key] = true;
      else {
        flags[key] = next;
        i += 1;
      }
    } else positional.push(arg);
  }
  return { flags, positional };
}

export function readEnv() {
  const file = join(root, ".env");
  const values = {};
  if (!existsSync(file)) return values;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (match) values[match[1]] = match[2];
  }
  return values;
}

/** Ejecuta un comando y devuelve su salida; falla con el mensaje del propio comando. */
export function capture(command, args, options = {}) {
  return execFileSync(command, args, { encoding: "utf8", cwd: root, stdio: ["ignore", "pipe", "pipe"], ...options }).trim();
}

/** Ejecuta un comando redirigiendo su stdout y/o stdin a archivos (binario seguro). */
export function runWithFiles(command, args, { stdout, stdin } = {}) {
  return new Promise((resolve, reject) => {
    const out = stdout ? openSync(stdout, "w") : "inherit";
    const input = stdin ? openSync(stdin, "r") : "ignore";
    const child = spawn(command, args, { cwd: root, stdio: [input, out, "inherit"] });
    child.on("error", reject);
    child.on("close", (code) => {
      if (typeof out === "number") closeSync(out);
      if (typeof input === "number") closeSync(input);
      code === 0 ? resolve() : reject(new Error(`${command} ${args.slice(0, 3).join(" ")} terminó con código ${code}`));
    });
  });
}

export function sha256(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(file)
      .on("data", (chunk) => hash.update(chunk))
      .on("end", () => resolve(hash.digest("hex")))
      .on("error", reject);
  });
}

export function listFiles(directory) {
  const found = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else found.push(full);
    }
  };
  if (existsSync(directory) && statSync(directory).isDirectory()) walk(directory);
  return found.map((file) => relative(directory, file).split("\\").join("/")).sort();
}

const SECRET = /(SECRET|PASSWORD|TOKEN|PASSPHRASE|KEY)/i;

/** Copia de la configuración sin secretos: sirve para saber con qué se hizo el backup. */
export function redactEnv(text) {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const match = /^(\s*[A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
      if (!match) return line;
      const value = /:\/\/[^:@/]+:[^@]*@/.test(match[2]) ? match[2].replace(/(:\/\/[^:@/]+:)[^@]*@/, "$1<redactado>@") : match[2];
      return SECRET.test(match[1]) ? `${match[1]}=<redactado>` : `${match[1]}=${value}`;
    })
    .join("\n");
}

export function timestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export async function qdrantJson(base, path, options = {}) {
  const response = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(120_000), ...options });
  if (!response.ok) throw new Error(`Qdrant ${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

/** Cantidad de filas por tabla, para comparar origen y destino. */
export const COUNT_SQL = [
  "users",
  "workspaces",
  "documents",
  "document_pages",
  "chunks",
  "conversations",
  "messages",
  "audit_logs",
  "question_traces",
]
  .map((table) => `select '${table}' as t, count(*) as n from ${table}`)
  .join(" union all ");

// Se pasa el archivo comprimido por nombre relativo y con cwd: el tar de Git Bash
// (GNU) interpreta "C:\..." como "host remoto" y el de Windows (bsdtar) no.
const slashes = (path) => path.split('\\').join('/');

export function tarCreate(archive, directory) {
  capture("tar", ["-czf", basename(archive), "-C", slashes(directory), "."], { cwd: dirname(archive) });
}

export function tarExtract(archive, directory) {
  capture("tar", ["-xzf", basename(archive), "-C", slashes(directory)], { cwd: dirname(archive) });
}
