// Crea la base legal_ai_test (si no existe) y le aplica las migraciones.
// No toca la base de la app. Requiere el contenedor de PostgreSQL de docker compose.
//   npm run db:test
//   DATABASE_URL_TEST=postgresql://legal:legal@localhost:5432/legal_ai_test npm run test:e2e -w @legal-ai/api
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { capture, root } from "./lib/ops.mjs";

const container = capture("docker", ["compose", "ps", "-q", "postgres"]);
if (!container) {
  console.error("No encuentro PostgreSQL. Levantalo con: docker compose up postgres -d");
  process.exit(1);
}
const exists = capture("docker", ["exec", container, "psql", "-U", "legal", "-d", "postgres", "-tAc", "select 1 from pg_database where datname='legal_ai_test'"]);
if (!exists.includes("1")) {
  capture("docker", ["exec", container, "psql", "-U", "legal", "-d", "postgres", "-c", "create database legal_ai_test"]);
  console.log("Base legal_ai_test creada.");
}
execFileSync(process.execPath, [join(root, "node_modules", "prisma", "build", "index.js"), "migrate", "deploy", "--schema", join(root, "apps", "api", "prisma", "schema.prisma")], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: "postgresql://legal:legal@localhost:5432/legal_ai_test" },
});
console.log("\nUsala con: DATABASE_URL_TEST=postgresql://legal:legal@localhost:5432/legal_ai_test");
