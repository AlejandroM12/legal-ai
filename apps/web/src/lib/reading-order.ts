/**
 * Orden de lectura de una página con dos columnas.
 *
 * pdf.js entrega los fragmentos de texto en el orden del archivo. Muchos
 * generadores escriben una línea de cada columna por vez, y el texto resultante
 * mezcla las dos columnas ("El depósito de garantía servicio de limpieza…").
 * Esta función detecta una zona de dos columnas y devuelve los índices en orden
 * de lectura: lo que está arriba, la columna izquierda, la derecha y lo que
 * está abajo.
 *
 * Es deliberadamente conservadora: no reordena tablas (celdas cortas), ni
 * páginas de una columna, ni páginas con más de una zona de columnas.
 * IMPORTANTE: apps/api/src/ingestion/reading-order.ts es una copia de este archivo;
 * el visor y el extractor tienen que ordenar igual para que la cita se ubique.
 */

export interface PositionedItem {
  /** Esquina inferior izquierda, en el espacio del PDF (y crece hacia arriba). */
  x: number;
  y: number;
  width: number;
  text: string;
}

const LINE_TOLERANCE = 2;
const MIN_LINES_WITH_BOTH_COLUMNS = 3;
const MIN_MEDIAN_WIDTH = 0.25;

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

export function readingOrder(
  items: PositionedItem[],
  pageWidth: number,
): number[] {
  const identity = items.map((_, index) => index);
  const real = identity.filter((index) => items[index].text.trim() !== '');
  if (real.length < 8 || pageWidth <= 0) return identity;

  // Líneas: fragmentos con la misma altura.
  const lines: number[][] = [];
  for (const index of [...real].sort((a, b) => items[b].y - items[a].y)) {
    const line = lines.find(
      (candidate) =>
        Math.abs(items[candidate[0]].y - items[index].y) <= LINE_TOLERANCE,
    );
    if (line) line.push(index);
    else lines.push([index]);
  }

  // Cada línea vota por las posiciones donde tiene fragmentos a ambos lados y
  // ninguno cruza.
  let gutter = -1;
  let best = 0;
  for (let x = pageWidth * 0.3; x <= pageWidth * 0.7; x += 3) {
    let votes = 0;
    for (const line of lines) {
      let left = false;
      let right = false;
      let crosses = false;
      for (const index of line) {
        const item = items[index];
        if (item.x + item.width <= x) left = true;
        else if (item.x >= x) right = true;
        else crosses = true;
      }
      if (left && right && !crosses) votes += 1;
    }
    if (votes > best) {
      best = votes;
      gutter = x;
    }
  }
  if (best < MIN_LINES_WITH_BOTH_COLUMNS) return identity;

  const bothLines = lines.filter((line) => {
    const hasLeft = line.some(
      (index) => items[index].x + items[index].width <= gutter,
    );
    const hasRight = line.some((index) => items[index].x >= gutter);
    return hasLeft && hasRight;
  });
  // Texto corrido en columnas tiene fragmentos largos; una tabla, celdas cortas.
  const widths = bothLines.flatMap((line) =>
    line.map((index) => items[index].width),
  );
  if (median(widths) < pageWidth * MIN_MEDIAN_WIDTH) return identity;

  const top = Math.max(...bothLines.map((line) => items[line[0]].y));
  const bottom = Math.min(...bothLines.map((line) => items[line[0]].y));

  const before: number[] = [];
  const left: number[] = [];
  const right: number[] = [];
  const after: number[] = [];
  let stream = before;
  for (const index of identity) {
    const item = items[index];
    if (item.text.trim() === '') {
      // Un fragmento vacío acompaña al anterior para no perder saltos de línea.
      stream.push(index);
      continue;
    }
    if (item.y > top + LINE_TOLERANCE) stream = before;
    else if (item.y < bottom - LINE_TOLERANCE) stream = after;
    else stream = item.x >= gutter ? right : left;
    stream.push(index);
  }
  return [...before, ...left, ...right, ...after];
}
