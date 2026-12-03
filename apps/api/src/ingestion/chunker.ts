export interface PageText {
  page: number;
  text: string;
  /** Numeración impresa en la página, si se pudo detectar. */
  label?: string | null;
  /** El texto salió de OCR y no de la capa de texto del PDF. */
  ocr?: boolean;
}

export interface ChunkDraft {
  page: number;
  chunkIndex: number;
  text: string;
  /** Título de la cláusula o artículo, si el fragmento empieza en uno. */
  heading: string | null;
}

const ORDINALS =
  'PRIMERA|SEGUNDA|TERCERA|CUARTA|QUINTA|SEXTA|S[ÉE]PTIMA|OCTAVA|NOVENA|D[ÉE]CIMA|UND[ÉE]CIMA|DUOD[ÉE]CIMA|VIG[ÉE]SIMA|TRIG[ÉE]SIMA';

/**
 * Una línea abre una unidad nueva si empieza como una cláusula o un artículo:
 * "CLÁUSULA TERCERA", "ARTÍCULO 12", "TERCERA:", "1.", "1.2)", "II." y los
 * títulos de las resoluciones y actas habituales en documentos argentinos.
 */
const UNIT_START = new RegExp(
  [
    '^(?:CL[ÁA]USULA|CAP[ÍI]TULO|T[ÍI]TULO|SECCI[ÓO]N|ANEXO|CONSIDERANDO|RESUELVE|VISTO|ART[ÍI]CULO|Art\\.)\\b',
    `^(?:${ORDINALS}|D[ÉE]CIMO\\s+\\w+|D[ÉE]CIMA\\s+\\w+)\\s*[:.\\-–)]`,
    '^Art[íi]culo\\s+\\d+',
    '^\\d{1,3}(?:\\.\\d{1,3})*[.)°]\\s+\\S',
    '^\\d{1,3}(?:\\.\\d{1,3})+\\s+\\p{Lu}',
    '^[IVXL]{1,6}[.)]\\s+\\S',
  ].join('|'),
  'u',
);

interface Unit {
  text: string;
  heading: string | null;
}

export function headingOf(line: string): string | null {
  const marker = UNIT_START.exec(line);
  if (!marker) return null;
  // El título llega hasta el primer punto o punto y coma que cierra una frase.
  const rest = line.slice(marker[0].length);
  const cut = rest.search(/[.;]\s/);
  const title = (
    cut >= 0 ? line.slice(0, marker[0].length + cut + 1) : line
  ).trim();
  return title.length > 90 ? `${title.slice(0, 87)}...` : title;
}

/** Párrafos y cláusulas de una página: cada unidad es una idea completa. */
export function splitUnits(pageText: string): Unit[] {
  const units: Unit[] = [];
  let current: string[] = [];
  let heading: string | null = null;
  const flush = () => {
    const text = current.join(' ').replace(/\s+/g, ' ').trim();
    if (text) units.push({ text, heading });
    current = [];
    heading = null;
  };
  for (const raw of pageText.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const opens = headingOf(line);
    if (opens !== null) {
      flush();
      heading = opens;
    }
    current.push(line);
  }
  flush();
  return units;
}

/** Corta una unidad larga por oraciones y, si hace falta, por ventana. */
function splitLong(text: string, size: number, overlap: number): string[] {
  const sentences = text.split(/(?<=[.;:!?])\s+/);
  const parts: string[] = [];
  let buffer = '';
  const push = () => {
    if (buffer.trim()) parts.push(buffer.trim());
    buffer = '';
  };
  for (const sentence of sentences) {
    if (sentence.length > size) {
      push();
      let start = 0;
      while (start < sentence.length) {
        const end = Math.min(start + size, sentence.length);
        parts.push(sentence.slice(start, end).trim());
        if (end >= sentence.length) break;
        const next = end - overlap;
        start = next > start ? next : start + 1;
      }
      continue;
    }
    if (buffer && buffer.length + 1 + sentence.length > size) {
      const tail = overlap > 0 ? buffer.slice(-overlap) : '';
      push();
      // El solapamiento arranca en el límite de una palabra.
      buffer = tail.includes(' ') ? tail.slice(tail.indexOf(' ') + 1) : '';
    }
    buffer = buffer ? `${buffer} ${sentence}` : sentence;
  }
  push();
  return parts;
}

/**
 * Fragmentos que respetan párrafos y cláusulas. Una cláusula nunca se mezcla
 * con la siguiente; las unidades chicas sin título (líneas sueltas) se pegan
 * a la que sigue. Cada fragmento conserva su página y, si lo tiene, el título.
 * El solapamiento solo se usa al partir una unidad que no entra en `size`.
 */
export function chunkPages(
  pages: PageText[],
  size: number,
  overlap: number,
): ChunkDraft[] {
  const windowSize = Math.max(1, size);
  const overlapSize = Math.max(0, Math.min(overlap, windowSize - 1));
  const chunks: ChunkDraft[] = [];
  let chunkIndex = 0;
  for (const page of pages) {
    if (!page.text.trim()) continue;
    const units = splitUnits(page.text);
    let carry: Unit | null = null;
    const emit = (unit: Unit) => {
      const parts =
        unit.text.length > windowSize
          ? splitLong(unit.text, windowSize, overlapSize)
          : [unit.text];
      parts.forEach((text) => {
        chunks.push({
          page: page.page,
          chunkIndex,
          text,
          heading: unit.heading,
        });
        chunkIndex += 1;
      });
    };
    for (const unit of units) {
      let merged = unit;
      if (carry) {
        merged = {
          text: `${carry.text} ${unit.text}`,
          heading: carry.heading ?? unit.heading,
        };
        carry = null;
      }
      // Una línea suelta sin título (p. ej. el encabezado del documento)
      // acompaña al párrafo siguiente en lugar de quedar como fragmento pobre.
      if (
        unit.heading === null &&
        merged === unit &&
        merged.text.length < 60 &&
        units.at(-1) !== unit
      ) {
        carry = merged;
        continue;
      }
      emit(merged);
    }
    if (carry) emit(carry);
  }
  return chunks;
}
