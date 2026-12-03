import { existsSync } from 'fs';
import { join } from 'path';

/**
 * La base guarda la ruta con que se subió el archivo, con la forma
 * "<almacenamiento>/<usuario>/<documento>.pdf" (absoluta o relativa, con "/" o
 * "\"). Tras restaurar un backup, o al mover la app entre el equipo y Docker, esa
 * ruta ya no existe: se busca "<usuario>/<documento>.pdf" dentro del directorio
 * de almacenamiento actual.
 */
export function resolveStoredFile(storagePath: string, storageDir: string) {
  const tail = storagePath.split(/[\\/]/).filter(Boolean).slice(-2);
  const portable = join(storageDir, ...tail);
  return existsSync(portable) ? portable : storagePath;
}
