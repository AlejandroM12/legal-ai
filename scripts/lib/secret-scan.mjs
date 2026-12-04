// Detección de secretos y de archivos que nunca deben versionarse. Sin servicios externos.
//   - Rutas prohibidas: .env, backups, volcados de base, modelos, claves.
//   - PDF solo en las carpetas de datos sintéticos permitidas.
//   - Contenido: claves privadas, tokens conocidos, JWT, contraseñas en asignaciones.
// Una línea puede excluirse con el comentario "secret-scan: allow".

const PDF_ALLOWED = [/^apps\/api\/eval\/corpus\/pdf\//, /^apps\/api\/eval\/fixtures\//, /^apps\/web\/e2e\/fixtures\//, /^apps\/web\/public\/demo\//];

const FORBIDDEN_PATH = [
  [/(^|\/)\.env$/, "archivo .env"],
  [/(^|\/)\.env\.(?!example$)[^/]+$/, "archivo .env.*"],
  [/(^|\/)backups\//, "carpeta de backups"],
  [/\.(dump|snapshot|sqlite3?|db)$/i, "volcado o base de datos"],
  [/\.tar\.gz(\.enc)?$/i, "backup comprimido"],
  [/\.traineddata$/i, "datos del OCR (se instalan con npm run ocr:setup)"],
  [/\.(gguf|safetensors|onnx|bin)$/i, "modelo descargado"],
  [/\.(pem|key|p12|pfx)$/i, "clave o certificado"],
  [/(^|\/)id_(rsa|ed25519|ecdsa)/, "clave SSH"],
  [/(^|\/)storage\//, "carpeta de PDF subidos"],
];

const PLACEHOLDER = /(change[-_ ]?me|example|placeholder|your[-_ ]|xxxx|<[^>]+>|\$\{|process\.env|ci-secret|ci-e2e-secret|test|dummy|redactado)/i;

const CONTENT_RULES = [
  [/-----BEGIN (RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/, "clave privada"],
  [/\bAKIA[0-9A-Z]{16}\b/, "clave de acceso de AWS"],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, "token de GitHub"],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, "token de Slack"],
  [/\bsk-[A-Za-z0-9]{32,}\b/, "clave de API (sk-...)"],
  [/\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}\b/, "JWT"],
];

// Un secreto asignado: o bien "CLAVE=valor" al estilo de un archivo .env, o bien una cadena entre
// comillas. El valor tiene que mezclar letras y dígitos o símbolos; "x.y.z" de código no cuenta.
const NAME = "[A-Za-z_]*(?:SECRET|PASSWORD|PASSWD|TOKEN|API[_-]?KEY|PASSPHRASE)[A-Za-z_]*";
const ENV_STYLE = new RegExp(`^\s*(?:export\s+)?(${NAME})\s*=\s*["']?([A-Za-z0-9+/=_!@#%^&*.-]{16,})["']?\s*$`);
const QUOTED = new RegExp(`\b(${NAME})\s*[:=]\s*["']([^"'\s]{16,})["']`, "i");
const looksRandom = (value) => /[A-Za-z]/.test(value) && /[0-9!@#%^&*]/.test(value) && !/^[a-z]+(-[a-z]+)+$/.test(value);

function secretAssignment(line) {
  const match = ENV_STYLE.exec(line) ?? QUOTED.exec(line);
  return match && looksRandom(match[2]) ? match : null;
}
const URL_CREDENTIALS = /\b[a-z][a-z0-9+.-]*:\/\/([^:@/\s]+):([^@/\s]{4,})@/i;

export function forbiddenPath(path) {
  for (const [pattern, reason] of FORBIDDEN_PATH) if (pattern.test(path)) return reason;
  if (/\.pdf$/i.test(path) && !PDF_ALLOWED.some((allowed) => allowed.test(path))) {
    return "PDF fuera de las carpetas de datos sintéticos permitidas";
  }
  return null;
}

export function scanText(path, text) {
  const findings = [];
  text.split(/\r?\n/).forEach((line, index) => {
    if (line.includes("secret-scan: allow")) return;
    for (const [pattern, label] of CONTENT_RULES) {
      if (pattern.test(line)) findings.push({ path, line: index + 1, label });
    }
    const assignment = secretAssignment(line);
    if (assignment && !PLACEHOLDER.test(assignment[2]) && !PLACEHOLDER.test(line)) {
      findings.push({ path, line: index + 1, label: `valor para ${assignment[1]}` });
    }
    const url = URL_CREDENTIALS.exec(line);
    // La contraseña de desarrollo del Compose (legal:legal) es pública y no cuenta.
    if (url && !/^(legal|postgres|password|user|root)$/i.test(url[2]) && !PLACEHOLDER.test(line)) {
      findings.push({ path, line: index + 1, label: "credenciales en una URL" });
    }
  });
  return findings;
}
