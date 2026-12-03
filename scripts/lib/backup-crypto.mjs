// Cifrado de backups: AES-256-GCM con clave derivada por scrypt de una frase.
// Formato: "LAIBK1" | sal (16) | iv (12) | texto cifrado | etiqueta GCM (16).
// GCM autentica: un archivo alterado o una frase equivocada fallan al descifrar,
// no producen basura en silencio.
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";

const MAGIC = Buffer.from("LAIBK1");
const SALT = 16;
const IV = 12;
const TAG = 16;

function deriveKey(passphrase, salt) {
  return new Promise((resolve, reject) =>
    scrypt(passphrase, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  );
}

export async function encryptFile(source, target, passphrase) {
  if (!passphrase) throw new Error("Falta la frase de cifrado.");
  const salt = randomBytes(SALT);
  const iv = randomBytes(IV);
  const cipher = createCipheriv("aes-256-gcm", await deriveKey(passphrase, salt), iv);
  const out = createWriteStream(target);
  out.write(Buffer.concat([MAGIC, salt, iv]));
  await pipeline(createReadStream(source), cipher, out, { end: false });
  await new Promise((resolve, reject) => out.end(cipher.getAuthTag(), (error) => (error ? reject(error) : resolve())));
}

export async function decryptFile(source, target, passphrase) {
  if (!passphrase) throw new Error("El backup está cifrado: falta la frase (variable BACKUP_PASSPHRASE).");
  const { size } = await stat(source);
  const header = MAGIC.length + SALT + IV;
  if (size < header + TAG) throw new Error("El archivo no parece un backup cifrado de LegalAI.");
  const handle = await open(source, "r");
  let start;
  let tag;
  try {
    start = Buffer.alloc(header);
    await handle.read(start, 0, header, 0);
    tag = Buffer.alloc(TAG);
    await handle.read(tag, 0, TAG, size - TAG);
  } finally {
    await handle.close();
  }
  if (!start.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("El archivo no parece un backup cifrado de LegalAI.");
  const salt = start.subarray(MAGIC.length, MAGIC.length + SALT);
  const iv = start.subarray(MAGIC.length + SALT);
  const decipher = createDecipheriv("aes-256-gcm", await deriveKey(passphrase, salt), iv);
  decipher.setAuthTag(tag);
  try {
    await pipeline(createReadStream(source, { start: header, end: size - TAG - 1 }), decipher, createWriteStream(target));
  } catch {
    throw new Error("No se pudo descifrar: la frase es incorrecta o el archivo fue modificado.");
  }
}

export async function isEncrypted(file) {
  const handle = await open(file, "r");
  try {
    const head = Buffer.alloc(MAGIC.length);
    await handle.read(head, 0, MAGIC.length, 0);
    return head.equals(MAGIC);
  } finally {
    await handle.close();
  }
}
