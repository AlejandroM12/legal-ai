# Backup y restauración

Todo lo de este documento se ejecutó de verdad sobre los datos locales del proyecto (ver «Prueba real» al final). Los scripts solo usan Node, Docker y `tar`; no hay servicios externos.

## Qué se respalda

| Dato | Cómo | Dónde queda |
| --- | --- | --- |
| PostgreSQL (usuarios, documentos, páginas, fragmentos, conversaciones, auditoría, migraciones aplicadas) | `pg_dump --format=custom` dentro del contenedor | `postgres.dump` |
| PDF originales | copia del volumen de la API (`/data/storage`) o de `--storage-dir` | `storage/<usuario>/<documento>.pdf` |
| Vectores (Qdrant) | snapshot de la colección por la API de Qdrant | `qdrant.snapshot` |
| Configuración | `.env` **sin secretos** (JWT, contraseñas y claves quedan como `<redactado>`) | `config.redacted.env` |
| Integridad | SHA-256 de cada archivo, conteos de filas y de vectores | `manifest.json` |

**Qué NO se respalda, a propósito:**

- Las **sesiones activas** (`refresh_sessions`): se excluye el contenido de la tabla. Un backup restaurado no reactiva sesiones de nadie.
- El `JWT_SECRET` y las contraseñas: no viajan en el backup. Después de restaurar, definí uno nuevo en `.env`; las sesiones anteriores quedan invalidadas (es lo esperado).
- Los modelos de Ollama: se vuelven a bajar con `ollama pull`.

Los vectores son **reconstruibles**: si el snapshot falta o falla, el backup sigue siendo válido. Se regeneran desde los PDF con `POST /documents/reindex-stale?all=true` (probado, ver tests de integración). Mientras tanto, la búsqueda textual de PostgreSQL sigue respondiendo (la búsqueda es híbrida), con menos calidad semántica.

## Cómo se usa

```bash
# Backup (en claro). Crea backups/legal-ai-<fecha>.tar.gz
npm run backup

# Backup cifrado (AES-256-GCM, clave derivada con scrypt). La frase va por variable de entorno, nunca por argumento:
BACKUP_PASSPHRASE='una frase larga y única' npm run backup     # -> backups/legal-ai-<fecha>.tar.gz.enc

# Probar la restauración SIN tocar nada de lo que está en uso (recomendado, y la prueba de que el backup sirve):
BACKUP_PASSPHRASE='...' npm run restore -- backups/legal-ai-<fecha>.tar.gz.enc --isolated
#   levanta PostgreSQL (:55432) y Qdrant (:56333) nuevos, restaura ahí y verifica contra el manifiesto.
#   Para borrarlos:  docker rm -f legal-ai-restore-pg legal-ai-restore-qdrant

# Restaurar sobre un entorno existente (exige --yes; se niega si la base ya tiene documentos, salvo --force):
npm run restore -- <archivo> --pg-container <contenedor> --qdrant-url http://localhost:6333 --storage-dir <carpeta> --yes
```

Opciones de `backup`: `--out <carpeta>`, `--storage-dir <carpeta local de PDF>` (si la API no corre en Docker), `--no-vectors`, `--pg-container`, `--qdrant-url`, `--collection`.

Prueba funcional de un entorno restaurado (sirve un PDF y responde una pregunta con citas):

```bash
node scripts/verify-restored-api.mjs --api http://localhost:3021 --pg-container legal-ai-restore-pg
```

## Cifrado de backups

- **Formato:** `LAIBK1 | sal(16) | iv(12) | texto cifrado | etiqueta GCM(16)`. AES-256-GCM autentica: una frase equivocada o un archivo alterado **fallan** al descifrar; no entregan datos corruptos en silencio. Probado en `scripts/backup-crypto.test.mjs` (ida y vuelta, frase incorrecta, archivo alterado, archivo que no es un backup, sal e IV distintos en cada cifrado).
- **Sin frase, el backup queda en claro** y contiene documentos legales completos: el script lo avisa al terminar. Guardalo en un lugar protegido.
- **Límites:** la frase la elegís vos; una frase débil debilita todo. No hay gestión de claves (rotación, custodia): para un uso profesional hace falta un gestor de secretos o cifrado de disco con clave en un HSM/KMS.
- El archivo intermedio sin cifrar se borra al terminar el cifrado, pero se escribe antes en la carpeta de destino y en un directorio temporal del sistema: en un equipo compartido, usá cifrado de disco.

## Limitaciones de seguridad de los archivos locales

- Los PDF subidos se guardan **sin cifrar** en `STORAGE_DIR` (o en el volumen `uploads` de Docker). Cualquiera con acceso al disco o al volumen los lee. La API los sirve solo al dueño (verificado), pero eso protege el acceso por HTTP, no el disco.
- PostgreSQL y Qdrant guardan el texto de los documentos sin cifrar en sus volúmenes. Qdrant, además, sin autenticación en este despliegue local (los puertos solo escuchan en `127.0.0.1`).
- Cifrado en reposo real = cifrado del disco/volumen (BitLocker, LUKS, FileVault). La aplicación no lo reemplaza.
- Los backups viven por defecto en `backups/` dentro del repositorio, que está en `.gitignore` (`backups/`, `*.tar.gz`, `*.tar.gz.enc`, `*.dump`, `*.snapshot`) y que el chequeo de secretos de la CI (`scripts/secret-scan.mjs`) verifica que no se versione. Igual: copialos fuera del equipo.

## Rutas de archivo portables

La base guarda la ruta con que se subió cada PDF (por ejemplo `storage\<usuario>\<id>.pdf` en una instalación de Windows). Al restaurar en otro equipo o en Docker esa ruta no existe, así que la API la reinterpreta: busca `<usuario>/<id>.pdf` dentro del `STORAGE_DIR` actual (`apps/api/src/common/stored-file.ts`, con test). Antes de este cambio, un backup restaurado en otro entorno no habría encontrado sus PDF.

## Prueba real (3 de diciembre de 2026)

Sobre la base y los archivos locales del proyecto:

1. `npm run backup` con cifrado: 12 archivos, 154 documentos, 619 fragmentos, 96 vectores en Qdrant.
2. `npm run restore -- <archivo> --isolated`: descifra, verifica los 12 hashes del manifiesto, levanta PostgreSQL y Qdrant nuevos, restaura y compara:

| Verificación | Resultado |
| --- | --- |
| Hash de cada archivo del backup | 12 de 12 coinciden |
| Filas por tabla (users 85, documents 154, document_pages 258, chunks 619, conversations 33, messages 64, audit_logs 320, question_traces 151) | idénticas |
| Sesiones heredadas | 0 (excluidas a propósito) |
| Vectores restaurados | 96 de 96 |
| Migraciones registradas | 4 |
| PDF presentes | 9 de 154; los otros 145 **ya no existían en el origen** (la base de desarrollo conserva documentos de las pruebas automáticas cuyos PDF vivían en carpetas temporales). El backup lo registra en el manifiesto y no lo oculta |

3. Prueba funcional con la API real contra el entorno restaurado: servió un PDF restaurado (`%PDF-`), autenticó a un usuario restaurado y respondió una pregunta con **1 cita verificada** sacada de los vectores restaurados (53 s, incluye la carga del modelo).
4. Se eliminaron los contenedores aislados. Los datos en uso no se tocaron: el backup solo lee.

**Hallazgos de la prueba que se corrigieron:** el `tar` de Git Bash interpreta `C:\` como un host remoto (los scripts usan rutas relativas con `cwd`); los PDF viven en `<usuario>/<id>.pdf` y el primer intento de comparar solo por nombre de archivo los daba por faltantes; y la restauración debe crear las carpetas por usuario.

## Qué falta

- Backup incremental y programado (hoy es manual).
- Backup de Qdrant por streaming para colecciones grandes: el snapshot se sube en memoria al restaurar, lo que sirve para decenas de MB, no para gigabytes.
- Retención y rotación de backups; copia fuera del equipo.
- Restauración probada solo en Windows + Docker Desktop. En Linux y macOS los comandos son los mismos, pero no se ejecutaron.
