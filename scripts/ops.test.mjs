// node --test scripts/ops.test.mjs   (npm run test:scripts)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseArgs, redactEnv } from "./lib/ops.mjs";

describe("redactEnv", () => {
  const text = [
    "JWT_SECRET=abc123",
    "DATABASE_URL=postgresql://legal:legal@localhost:5432/legal_ai",
    "CHAT_MODEL=llama3.1",
    "POSTGRES_PASSWORD=legal",
    "BACKUP_PASSPHRASE=frase",
    "# comentario",
  ].join("\n");
  const out = redactEnv(text);

  it("oculta secretos y credenciales", () => {
    assert.match(out, /JWT_SECRET=<redactado>/);
    assert.match(out, /POSTGRES_PASSWORD=<redactado>/);
    assert.match(out, /BACKUP_PASSPHRASE=<redactado>/);
    assert.doesNotMatch(out, /abc123|frase/);
  });

  it("oculta la clave dentro de una URL pero conserva el resto", () => {
    assert.match(out, /DATABASE_URL=postgresql:\/\/legal:<redactado>@localhost:5432\/legal_ai/);
  });

  it("deja la configuración que no es secreta", () => {
    assert.match(out, /CHAT_MODEL=llama3.1/);
    assert.match(out, /# comentario/);
  });
});

describe("parseArgs", () => {
  it("separa banderas con y sin valor", () => {
    const { flags, positional } = parseArgs(["backup.tar.gz", "--isolated", "--out", "x", "--yes"]);
    assert.deepEqual(positional, ["backup.tar.gz"]);
    assert.deepEqual(flags, { isolated: true, out: "x", yes: true });
  });
});
