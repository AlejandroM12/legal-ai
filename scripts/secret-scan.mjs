// Revisa los archivos versionados (git ls-files) en busca de secretos y archivos prohibidos.
//   node scripts/secret-scan.mjs          -> falla (código 1) si encuentra algo
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { capture, root } from "./lib/ops.mjs";
import { forbiddenPath, scanText } from "./lib/secret-scan.mjs";

const files = capture("git", ["ls-files", "-z"]).split("\0").filter(Boolean);
const problems = [];
let scanned = 0;
for (const file of files) {
  const reason = forbiddenPath(file);
  if (reason) {
    problems.push(`${file}: ${reason}`);
    continue;
  }
  const full = join(root, file);
  let size = 0;
  try {
    size = statSync(full).size;
  } catch {
    continue; // versionado pero ausente en el árbol de trabajo
  }
  if (size > 2_000_000 || /\.(png|jpe?g|gif|ico|pdf|woff2?|ttf|mp4|webm|lock)$/i.test(file) || file.endsWith("package-lock.json")) continue;
  const text = readFileSync(full, "utf8");
  if (text.includes("\0")) continue;
  scanned += 1;
  for (const finding of scanText(file, text)) problems.push(`${finding.path}:${finding.line}: ${finding.label}`);
}
if (problems.length) {
  console.error(`Se encontraron ${problems.length} problema(s):\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  console.error('\nSi es un falso positivo, agregá el comentario "secret-scan: allow" en esa línea.');
  process.exit(1);
}
console.log(`Sin secretos ni archivos prohibidos (${files.length} archivos versionados, ${scanned} revisados por contenido).`);
