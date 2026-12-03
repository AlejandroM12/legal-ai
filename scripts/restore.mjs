// Restaura un backup de LegalAI y verifica el resultado contra su manifiesto.
//
//   npm run restore -- backups/legal-ai-<fecha>.tar.gz --isolated
//       Levanta PostgreSQL y Qdrant NUEVOS (puertos 55432 y 56333, carpeta aparte),
//       restaura ahí y verifica. No toca los datos en uso. Es la prueba recomendada.
//
//   npm run restore -- <archivo> --pg-container <c> --qdrant-url <url> --storage-dir <dir> --yes
//       Restaura sobre un entorno existente. Se niega si la base destino tiene datos
//       (agregá --force para reemplazarlos) y siempre exige --yes.
//
// Si el backup está cifrado, definí BACKUP_PASSPHRASE. Con --cleanup se borran los
// contenedores del modo aislado al terminar.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { decryptFile, isEncrypted } from "./lib/backup-crypto.mjs";
import { COUNT_SQL, capture, listFiles, parseArgs, qdrantJson, readEnv, root, runWithFiles, sha256, tarExtract, timestamp } from "./lib/ops.mjs";

const { flags, positional } = parseArgs(process.argv.slice(2));
const archive = positional[0] && resolve(positional[0]);
if (!archive || !existsSync(archive)) {
  console.error("Uso: npm run restore -- <backup.tar.gz[.enc]> --isolated");
  process.exit(2);
}
const env = readEnv();
const collection = flags.collection ?? env.QDRANT_COLLECTION ?? "legal_chunks";
const stage = mkdtempSync(join(tmpdir(), "legal-ai-restore-"));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
let failures = 0;

const check = (label, ok, detail = "") => {
  if (!ok) failures += 1;
  console.log(`  ${ok ? "ok   " : "FALLA"} ${label}${detail ? ` (${detail})` : ""}`);
};

async function waitFor(label, probe, tries = 60) {
  for (let i = 0; i < tries; i += 1) {
    if (await probe().catch(() => false)) return;
    await sleep(1000);
  }
  throw new Error(`${label} no respondió a tiempo`);
}

try {
  // 1. Abrir el archivo (descifrar si hace falta) y comprobar el manifiesto.
  let tarball = archive;
  if (await isEncrypted(archive)) {
    console.log("- Descifrando");
    tarball = join(stage, "backup.tar.gz");
    await decryptFile(archive, tarball, process.env.BACKUP_PASSPHRASE);
  }
  const content = join(stage, "content");
  mkdirSync(content);
  tarExtract(tarball, content);
  const manifest = JSON.parse(readFileSync(join(content, "manifest.json"), "utf8"));
  console.log(`- Backup del ${manifest.createdAt}`);
  console.log("Integridad del archivo");
  for (const [file, hash] of Object.entries(manifest.files)) {
    check(file, existsSync(join(content, file)) && (await sha256(join(content, file))) === hash);
  }
  if (failures > 0) throw new Error("El backup está dañado o fue modificado: no se restaura.");

  // 2. Destino.
  const isolated = Boolean(flags.isolated);
  if (!isolated && !flags.yes) throw new Error("Restaurar sobre un entorno existente exige --yes. Para probar sin riesgo usá --isolated.");
  const run = timestamp();
  let target;
  if (isolated) {
    const storageDir = join(root, "backups", `restore-test-${run}`, "storage");
    mkdirSync(storageDir, { recursive: true });
    target = { pg: "legal-ai-restore-pg", qdrant: "http://localhost:56333", storage: storageDir };
    console.log("- Entorno aislado: PostgreSQL :55432, Qdrant :56333");
    try {
      capture("docker", ["rm", "-f", "legal-ai-restore-pg", "legal-ai-restore-qdrant"]);
    } catch {
      // no había restos de una prueba anterior
    }
  } else {
    target = {
      pg: flags["pg-container"] ?? capture("docker", ["compose", "ps", "-q", "postgres"]),
      qdrant: (flags["qdrant-url"] ?? env.QDRANT_URL ?? "http://localhost:6333").replace(/\/$/, ""),
      storage: flags["storage-dir"] ? resolve(flags["storage-dir"]) : null,
    };
    if (!target.pg || !target.storage) throw new Error("Indicá --pg-container y --storage-dir del entorno destino.");
  }
  const psql = (sql) => capture("docker", ["exec", target.pg, "psql", "-U", "legal", "-d", "legal_ai", "-tAF", ",", "-c", sql]);

  if (isolated) {
    capture("docker", ["run", "-d", "--name", "legal-ai-restore-pg", "-e", "POSTGRES_USER=legal", "-e", "POSTGRES_PASSWORD=legal", "-e", "POSTGRES_DB=legal_ai", "-p", "127.0.0.1:55432:5432", "postgres:16-alpine"]);
    capture("docker", ["run", "-d", "--name", "legal-ai-restore-qdrant", "-p", "127.0.0.1:56333:6333", "qdrant/qdrant:v1.19.0"]);
    await waitFor("PostgreSQL", async () => capture("docker", ["exec", "legal-ai-restore-pg", "pg_isready", "-U", "legal", "-d", "legal_ai"]).includes("accepting"));
    await sleep(2000);
    await waitFor("Qdrant", async () => (await fetch(`${target.qdrant}/collections`)).ok);
  } else {
    const existing = Number(psql("select count(*) from information_schema.tables where table_name='documents'").trim() || 0) > 0 ? Number(psql("select count(*) from documents")) : 0;
    if (existing > 0 && !flags.force) throw new Error(`La base destino ya tiene ${existing} documentos. Agregá --force para reemplazarla.`);
  }

  // 3. Restaurar.
  console.log("- PostgreSQL: pg_restore");
  await runWithFiles("docker", ["exec", "-i", target.pg, "pg_restore", "-U", "legal", "-d", "legal_ai", "--no-owner", "--clean", "--if-exists"], { stdin: join(content, "postgres.dump") });

  console.log("- Documentos originales");
  mkdirSync(target.storage, { recursive: true });
  for (const file of listFiles(join(content, "storage"))) {
    mkdirSync(dirname(join(target.storage, file)), { recursive: true });
    copyFileSync(join(content, "storage", file), join(target.storage, file));
  }

  const hasSnapshot = existsSync(join(content, "qdrant.snapshot"));
  if (hasSnapshot) {
    console.log("- Qdrant: snapshot");
    const form = new FormData();
    form.append("snapshot", new Blob([readFileSync(join(content, "qdrant.snapshot"))]), "qdrant.snapshot");
    await qdrantJson(target.qdrant, `/collections/${collection}/snapshots/upload?priority=snapshot&wait=true`, { method: "POST", body: form });
  } else {
    console.log("- Sin snapshot de vectores: hay que reconstruirlos (POST /documents/reindex-stale?all=true).");
  }

  // 4. Verificar contra el manifiesto.
  console.log("Verificación del destino");
  const restored = Object.fromEntries(psql(COUNT_SQL).split(/\r?\n/).map((line) => line.split(",")).map(([t, n]) => [t, Number(n)]));
  for (const [table, n] of Object.entries(manifest.counts)) check(`${table}: ${n} filas`, restored[table] === n, `restauradas ${restored[table]}`);
  const sessions = Number(psql("select count(*) from refresh_sessions"));
  check("sin sesiones activas heredadas", sessions === 0, `${sessions}`);
  const stored = psql("select regexp_replace(replace(storage_path,'\\','/'),'^.*/([^/]+/[^/]+)$','\\1') from documents").split(/\r?\n/).filter(Boolean);
  let missing = 0;
  for (const file of stored) if (!existsSync(join(target.storage, file))) missing += 1;
  // Los que ya faltaban en el origen no son una falla de la restauración.
  const expectedMissing = manifest.documentsWithoutFile ?? 0;
  check(`PDF presentes: ${stored.length - missing} de ${stored.length}`, missing === expectedMissing, `faltan ${missing}; el backup ya registraba ${expectedMissing} sin archivo en el origen`);
  if (hasSnapshot && manifest.vectors) {
    const info = await qdrantJson(target.qdrant, `/collections/${collection}`);
    const points = info.result.points_count ?? info.result.vectors_count;
    check(`vectores: ${manifest.vectors.points}`, points === manifest.vectors.points, `restaurados ${points}`);
  }
  const migrations = Number(psql("select count(*) from _prisma_migrations where finished_at is not null"));
  check("migraciones aplicadas registradas", migrations > 0, `${migrations}`);

  if (isolated) {
    console.log(`\nEntorno aislado listo (datos en ${target.storage}).`);
    console.log("Para probar la API contra él:");
    console.log(`  DATABASE_URL=postgresql://legal:legal@localhost:55432/legal_ai QDRANT_URL=${target.qdrant} STORAGE_DIR=${target.storage} PORT=3021 npm run start:dev -w @legal-ai/api`);
    console.log("Para borrarlo:  docker rm -f legal-ai-restore-pg legal-ai-restore-qdrant");
    if (flags.cleanup) capture("docker", ["rm", "-f", "legal-ai-restore-pg", "legal-ai-restore-qdrant"]);
  }
  console.log(failures === 0 ? "\nRestauración verificada." : `\n${failures} verificación(es) fallaron.`);
  process.exitCode = failures === 0 ? 0 : 1;
} catch (error) {
  console.error(`\nError: ${error.message}`);
  process.exitCode = 1;
} finally {
  rmSync(stage, { recursive: true, force: true });
}
