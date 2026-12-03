export const statusLabel: Record<string, string> = {
  UPLOADED: "En cola",
  PROCESSING: "Procesando",
  PROCESSED: "Listo",
  FAILED: "Falló",
};

export const stageLabel: Record<string, string> = {
  queued: "En cola",
  reading: "Leyendo el PDF",
  embedding: "Indexando",
  saving: "Guardando",
};

export function formatBytes(size: number) {
  if (size >= 1024 ** 3) return `${(size / 1024 ** 3).toFixed(1)} GB`;
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.ceil(size / 1024))} KB`;
}

export function formatDuration(ms: number) {
  if (ms < 1000) return `${ms} ms`;
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds} s`;
  const minutes = Math.floor(totalSeconds / 60);
  const rest = totalSeconds % 60;
  if (rest === 0) return `${minutes} min`;
  return `${minutes} min ${rest} s`;
}

export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("es-AR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
