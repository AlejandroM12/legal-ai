// node --test scripts/backup-crypto.test.mjs   (npm run test:scripts)
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { decryptFile, encryptFile, isEncrypted } from "./lib/backup-crypto.mjs";

const dir = mkdtempSync(join(tmpdir(), "backup-crypto-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const plain = join(dir, "plain.bin");
const data = randomBytes(300_000);
writeFileSync(plain, data);

describe("cifrado de backups", () => {
  it("cifra y descifra devolviendo los mismos bytes", async () => {
    const enc = join(dir, "a.enc");
    const out = join(dir, "a.out");
    await encryptFile(plain, enc, "frase de prueba");
    assert.equal(await isEncrypted(enc), true);
    assert.equal(await isEncrypted(plain), false);
    assert.notDeepEqual(readFileSync(enc).subarray(40, 100), data.subarray(0, 60));
    await decryptFile(enc, out, "frase de prueba");
    assert.deepEqual(readFileSync(out), data);
  });

  it("falla con una frase equivocada", async () => {
    const enc = join(dir, "b.enc");
    await encryptFile(plain, enc, "correcta");
    await assert.rejects(decryptFile(enc, join(dir, "b.out"), "incorrecta"), /frase es incorrecta o el archivo fue modificado/);
  });

  it("detecta un archivo alterado", async () => {
    const enc = join(dir, "c.enc");
    await encryptFile(plain, enc, "frase");
    const bytes = readFileSync(enc);
    bytes[bytes.length - 100] ^= 0xff;
    writeFileSync(enc, bytes);
    await assert.rejects(decryptFile(enc, join(dir, "c.out"), "frase"), /modificado/);
  });

  it("rechaza un archivo que no es un backup cifrado", async () => {
    await assert.rejects(decryptFile(plain, join(dir, "d.out"), "frase"), /no parece un backup cifrado/);
  });

  it("dos cifrados del mismo contenido no coinciden (sal e iv aleatorios)", async () => {
    await encryptFile(plain, join(dir, "e1.enc"), "frase");
    await encryptFile(plain, join(dir, "e2.enc"), "frase");
    assert.notDeepEqual(readFileSync(join(dir, "e1.enc")), readFileSync(join(dir, "e2.enc")));
  });
});
