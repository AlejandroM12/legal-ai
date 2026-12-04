// node --test scripts/secret-scan.test.mjs   (npm run test:scripts)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { forbiddenPath, scanText } from "./lib/secret-scan.mjs";

describe("rutas prohibidas", () => {
  for (const path of [".env", "apps/api/.env.local", "backups/legal-ai.tar.gz.enc", "x/y.dump", "apps/api/spa.traineddata", "models/llama.gguf", "keys/server.pem", "apps/api/storage/u/a.pdf", "docs/contrato-real.pdf"]) {
    it(`rechaza ${path}`, () => assert.ok(forbiddenPath(path)));
  }
  for (const path of [".env.example", "apps/api/eval/corpus/pdf/locacion-vivienda-a.pdf", "apps/web/e2e/fixtures/tabla-honorarios.pdf", "apps/web/public/demo/contrato-locacion.pdf", "docs/ROADMAP.md"]) {
    it(`permite ${path}`, () => assert.equal(forbiddenPath(path), null));
  }
});

describe("contenido", () => {
  it("detecta una clave privada y un token de GitHub", () => {
    assert.equal(scanText("a", "-----BEGIN RSA PRIVATE KEY-----").length, 1); // secret-scan: allow
    assert.equal(scanText("a", `const t = "ghp_${"a1B2".repeat(9)}"`).length, 1);
  });
  it("detecta una contraseña real asignada", () => {
    assert.equal(scanText("a", 'DB_PASSWORD="Zk9!xQ2mPw8vLr4Tn7Hs"').length, 1);
  });
  it("detecta credenciales en una URL de conexión", () => {
    assert.equal(scanText("a", "DATABASE_URL=postgresql://admin:S3gur4Prod9@db.interno:5432/app").length, 1); // secret-scan: allow
  });
  it("deja pasar marcadores de posición y la contraseña pública del Compose", () => {
    assert.equal(scanText("a", "JWT_SECRET=change-me-in-local-env").length, 0);
    assert.equal(scanText("a", "DATABASE_URL: postgresql://legal:legal@postgres:5432/legal_ai").length, 0);
    assert.equal(scanText("a", "const secret = process.env.JWT_SECRET_VALUE_FROM_CONFIG").length, 0);
  });
  it("respeta el comentario de exclusión", () => {
    assert.equal(scanText("a", 'API_KEY="Zk9!xQ2mPw8vLr4Tn7Hs" // secret-scan: allow').length, 0);
  });
});
