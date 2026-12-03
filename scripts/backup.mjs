// Backup de LegalAI: base de datos, PDF originales, vectores y configuración.
// Solo LEE del sistema en uso; escribe únicamente en la carpeta de destino.
//
//   npm run backup                          -> backups/legal-ai-<fecha>.tar.gz
//   BACKUP_PASSPHRASE=... npm run backup    -> backups/legal-ai-<fecha>.tar.gz.enc (AES-256-GCM)
//
// Opciones: --out <carpeta>  --storage-dir <carpeta local de PDF>  --no-vectors
//           --pg-container <nombre>  --qdrant-url <url>  --collection <nombre>
import { copyFileSync, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { encryptFile } from "./lib/backup-crypto.mjs";
import { COUNT_SQL, capture, listFiles, parseArgs, qdrantJson, readEnv, redactEnv, root, runWithFiles, sha256, tarCreate, timestamp } from "./lib/ops.mjs";

const { flags } = parseArgs(process.argv.slice(2));
const env = readEnv();
const outDir = flags.out ?? join(root, "backups");
const qdrant = (flags["qdrant-url"] ?? env.QDRANT_URL ?? "http://localhost:6333").replace(/\/$/, "");
const collection = flags.collection ?? env.QDRANT_COLLECTION ?? "legal_chunks";
const passphrase = process.env.BACKUP_PASSPHRASE;
const name = `legal-ai-${timestamp()}`;

mkdirSync(outDir, { recursive: true });
const stage = mkdtempSync(join(tmpdir(), "legal-ai-backup-"));
const manifest = { format: 1, createdAt: new Date().toISOString(), app: "legal-ai", files: {}, counts: {}, vectors: null };

function step(text) {
  console.log(`- ${text}`);
}

try {
  // 1. PostgreSQL (formato custom: comprimido y restaurable por tabla).
  const container = flags["pg-container"] ?? capture("docker", ["compose", "ps", "-q", "postgres"]);
  if (!container) throw new Error("No encuentro el contenedor de PostgreSQL. Levantalo con: docker compose up postgres -d");
  step("PostgreSQL: pg_dump");
  await runWithFiles(
    "docker",
    ["exec", container, "pg_dump", "-U", "legal", "-d", "legal_ai", "--format=custom", "--no-owner", "--exclude-table-data=refresh_sessions"],
    { stdout: join(stage, "postgres.dump") },
  );
  const counts = capture("docker", ["exec", container, "psql", "-U", "legal", "-d", "legal_ai", "-tAF", ",", "-c", COUNT_SQL]);
  for (const line of counts.split(/\r?\n/)) {
    const [table, n] = line.split(",");
    if (table) manifest.counts[table] = Number(n);
  }

  // 2. PDF originales: carpeta local o volumen del contenedor de la API.
  step("Documentos originales");
  const storage = join(stage, "storage");
  mkdirSync(storage);
  if (flags["storage-dir"]) {
    for (const file of listFiles(flags["storage-dir"])) copyFileSync(join(flags["storage-dir"], file), join(storage, file));
  } else {
    capture("docker", ["compose", "cp", "api:/data/storage/.", storage]);
  }

  // Documentos registrados en la base cuyo PDF no está en el almacenamiento (por
  // ejemplo, restos de pruebas automáticas): el backup no puede inventarlos.
  const registered = capture("docker", ["exec", container, "psql", "-U", "legal", "-d", "legal_ai", "-tAc", "select regexp_replace(replace(storage_path,'\\','/'),'^.*/([^/]+/[^/]+)$','\\1') from documents"])
    .split(/\r?\n/)
    .filter(Boolean);
  const present = new Set(listFiles(storage));
  manifest.documentsWithoutFile = registered.filter((file) => !present.has(file)).length;
  if (manifest.documentsWithoutFile > 0) {
    console.warn(`  aviso: ${manifest.documentsWithoutFile} de ${registered.length} documentos de la base no tienen su PDF en el almacenamiento (restos de pruebas o archivos borrados a mano).`);
  }

  // 3. Vectores: snapshot de Qdrant. Si falla, el backup sigue siendo válido porque
  // los vectores se reconstruyen desde los PDF (ver docs/operations/BACKUP_RESTORE.md).
  if (!flags["no-vectors"]) {
    try {
      step("Qdrant: snapshot de la colección");
      const created = await qdrantJson(qdrant, `/collections/${collection}/snapshots?wait=true`, { method: "POST" });
      const snapshot = created.result.name;
      const response = await fetch(`${qdrant}/collections/${collection}/snapshots/${snapshot}`);
      if (!response.ok || !response.body) throw new Error(`descarga del snapshot: ${response.status}`);
      await pipeline(Readable.fromWeb(response.body), createWriteStream(join(stage, "qdrant.snapshot")));
      await qdrantJson(qdrant, `/collections/${collection}/snapshots/${snapshot}`, { method: "DELETE" });
      const info = await qdrantJson(qdrant, `/collections/${collection}`);
      manifest.vectors = { collection, points: info.result.points_count ?? info.result.vectors_count ?? null };
    } catch (error) {
      console.warn(`  aviso: no se guardaron los vectores (${error.message}). Se podrán reconstruir desde los PDF.`);
    }
  }

  // 4. Configuración sin secretos.
  step("Configuración (sin secretos)");
  const envFile = join(root, ".env");
  writeFileSync(join(stage, "config.redacted.env"), existsSync(envFile) ? redactEnv(readFileSync(envFile, "utf8")) : "# sin .env\n");

  // 5. Manifiesto con hash de cada archivo, para verificar al restaurar.
  for (const file of listFiles(stage)) manifest.files[file] = await sha256(join(stage, file));
  writeFileSync(join(stage, "manifest.json"), JSON.stringify(manifest, null, 2));

  // 6. Empaquetar y, si hay frase, cifrar.
  const archive = join(outDir, `${name}.tar.gz`);
  tarCreate(archive, stage);
  let final = archive;
  if (passphrase) {
    step("Cifrando (AES-256-GCM)");
    final = `${archive}.enc`;
    await encryptFile(archive, final, passphrase);
    rmSync(archive);
  }
  console.log(`\nBackup listo: ${final}`);
  console.log(`  ${Object.keys(manifest.files).length} archivos · ${manifest.counts.documents ?? "?"} documentos · ${manifest.counts.chunks ?? "?"} fragmentos`);
  console.log(passphrase ? "  Cifrado: sí. Guardá la frase por separado: sin ella no se puede restaurar." : "  Cifrado: NO. Contiene documentos legales en claro; guardalo en un lugar protegido o definí BACKUP_PASSPHRASE.");
} finally {
  rmSync(stage, { recursive: true, force: true });
}
