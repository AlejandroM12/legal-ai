# Preparación para publicar

Revisión del 4 de diciembre de 2026. Sin push ni deploy hechos.

## Estado

- Rama `main`, 47 commits (17 locales sin subir). `origin/main` remoto = `e53f44c`, ancestro de `HEAD`: el primer push es **fast-forward**.
- Un solo autor (`alejandrom12 <alejandro.morel1905@gmail.com>`). Ese email **quedará público** al subir: si no querés eso, cambiá `git config user.email` a la dirección `noreply` de GitHub y reescribí los commits antes del push.
- 0 menciones de Co-Authored-By.
- Archivos tuyos sin versionar, intactos (fecha de modificación 27/09/2026): `apps/api/reprocess-document.ts`, `pnpm-lock.yaml`. **No los agregues**: `pnpm-lock.yaml` junto a `package-lock.json` haría que Vercel use pnpm.

## Escaneo de secretos y datos privados (historial completo)

- Rutas prohibidas (`.env`, backups, volcados, modelos, claves, `storage/`) en cualquier commit: **ninguna**.
- PDF fuera de las carpetas sintéticas: **ninguno** (todos son ficticios o normas oficiales).
- Patrones de claves privadas, tokens de AWS/GitHub/Slack/JWT, contraseñas asignadas: solo valores ficticios de tests.
- `node scripts/secret-scan.mjs` sobre lo versionado: limpio.
- **Detalle menor:** `apps/api/eval/corpus/results/final-equilibrado.json` contiene una ruta local `C:\Users\usuario\…` (dentro de un mensaje de error). No es un secreto; revela tu usuario de Windows. Si querés sacarla del historial antes del primer push, reescribí solo los commits locales (por ejemplo con `git filter-branch --tree-filter` sobre `origin/main..HEAD`) y revisalo antes de subir.
- Datos personales: el nombre y el email solo están en los metadatos de Git.

## Peso

`.git` 18 MB (pack 12,7 MiB). El archivo más pesado es `docs/screenshots/videos/recorrido-escritorio.webm` (7,2 MB, ~55 % del historial); `docs/screenshots` suma 12 MB con 48 archivos. Está bien para GitHub; si preferís un repositorio liviano, sacá el video del repo y subilo a Releases.

## Qué podría bloquear la publicación

1. **Nada técnico bloqueante**, pero decidí antes: el email de autor público y la ruta local (arriba).
2. **La CI nunca corrió en GitHub.** Lo que depende de la red o de Linux no se probó (`ocr:setup` descarga de GitHub, `docker compose build`, Playwright con `--with-deps`). Es probable que el primer run pida 1 o 2 ajustes. Los archivos del índice de Git están en LF (bien para Linux); `npm ci --dry-run` pasa; los dos YAML son válidos.
3. `npm audit`: 4 altas de la CLI de Prisma (no bloquea: la CI solo falla con críticas).
4. Riesgos de uso en `docs/security/KNOWN_RISKS.md` (atribución documental, contradicciones, inyección); el README ya los enlaza.
5. Solo se despliega la web: la API, PostgreSQL, Qdrant y Ollama quedan en tu equipo.

## Modelos de Ollama (espacio en disco)

| Modelo | Tamaño | ¿Se usa? |
| --- | --- | --- |
| `llama3.1` | 4,9 GB | **Sí** (tu `.env` y los perfiles) |
| `nomic-embed-text` | 0,27 GB | **Sí** (tu `.env`; tus documentos actuales están indexados con él) |
| `bge-m3` | 1,2 GB | **Sí** (perfiles y valor por defecto de instalaciones nuevas) |
| `qwen2.5:7b` | 4,7 GB | No. Alternativa que empató con llama3.1 |
| `gemma3:4b` | 3,4 GB | No. Falló con este diseño |
| `llama3.2:3b` | 2,0 GB | No. Falló con este diseño |
| `qwen2.5:3b` | 1,9 GB | No. Falló con este diseño |
| `qwen3-embedding:0.6b` | 0,64 GB | No |

Se pueden borrar `gemma3:4b`, `llama3.2:3b`, `qwen2.5:3b` y `qwen3-embedding:0.6b` (**7,9 GB**) sin perder nada que el proyecto use; con `qwen2.5:7b` son **12,6 GB**. Comando: `ollama rm gemma3:4b llama3.2:3b qwen2.5:3b qwen3-embedding:0.6b`. No se borró nada.

## La demo (`/demo`)

Verificado con un navegador real, con la **API y Qdrant detenidos**: carga, abre la respuesta, abre el PDF con la frase marcada y **hace 0 peticiones a la API**, sin errores de consola ni de red. Depende solo de archivos estáticos de `apps/web`: `/demo/qa.json`, los 3 PDF de `public/demo` (28 KB en total) y `/pdfjs/*` (lo genera el build con `scripts/copy-pdfjs.mjs`). **No depende de Ollama, PostgreSQL ni Qdrant**, ni de la API.

## Desplegar solo la demo: Vercel (recomendado)

- **Costo:** el plan Hobby es gratuito (uso personal, no comercial); no se cobra nada salvo que pases a un plan pago. Cloudflare Pages exigiría adaptar Next 16 (OpenNext/Workers): más frágil, y no se probó.
- **Riesgo a resolver antes:** el proyecto web también contiene las pantallas privadas (`/login`, `/register`, `/workspace`, `/documents`, `/settings`). Sin API quedan inertes, pero **con `NEXT_PUBLIC_API_URL` sin definir apuntan a `http://localhost:3001`**: el navegador de un visitante mandaría su email y contraseña a *su propio* `localhost`. Hay que definir la variable y redirigir esas rutas.
- No hay endpoints privados expuestos: la API no se despliega.

### Pasos exactos (cuando lo autorices)

1. Subí el repositorio a GitHub (sección siguiente).
2. En Vercel: *Add New → Project →* importar `AlejandroM12/legal-ai`.
3. **Root Directory:** `apps/web` (dejá activado «Include source files outside of the Root Directory»). Framework: Next.js. Node: 22.x.
4. **Environment Variables:** `NEXT_PUBLIC_API_URL` = `https://api.invalid` (un dominio que no resuelve; evita que se use `localhost`).
5. Creá `apps/web/vercel.json` antes de desplegar (configuración, no código de la app):

```json
{
  "redirects": [
    { "source": "/login", "destination": "/demo", "permanent": false },
    { "source": "/register", "destination": "/demo", "permanent": false },
    { "source": "/workspace", "destination": "/demo", "permanent": false },
    { "source": "/documents", "destination": "/demo", "permanent": false },
    { "source": "/documents/:id", "destination": "/demo", "permanent": false },
    { "source": "/dashboard", "destination": "/demo", "permanent": false },
    { "source": "/settings", "destination": "/demo", "permanent": false }
  ]
}
```

6. *Deploy.* El build corre `prebuild` (copia pdf.js a `public/pdfjs`) y descarga las fuentes de Google en la compilación (hace falta red, como en tu equipo).
7. Probar en la URL pública: `/demo` abre y marca una cita; `/login` redirige a `/demo`; en DevTools → Red, sin peticiones a otro origen.
8. Cosmético pendiente (no se tocó): en la demo pública, «Crear cuenta» e «Iniciar sesión» redirigen a la propia demo.

## Primer push a GitHub (instrucciones; no ejecutadas)

```bash
cd legal-ai
git status --short                      # solo deben figurar reprocess-document.ts y pnpm-lock.yaml (sin agregar)
node scripts/secret-scan.mjs            # debe decir "Sin secretos..."
git log --oneline origin/main..HEAD     # los commits locales
git push origin main                    # fast-forward; no uses --force
```

Después, en GitHub: *Settings → Code security →* activar **Secret scanning** y **Push protection**; mirar la pestaña **Actions** (el flujo `CI` arranca solo con el push). El flujo `Evaluación con Ollama real` es manual y exige un runner propio: no correrá. Si el primer run de CI falla, los sospechosos, en orden: `ocr:setup` (descarga), `docker compose build`, `playwright install --with-deps`.
