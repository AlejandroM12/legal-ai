// PDF sintéticos con diseños difíciles para probar el visor y el extractor:
// tabla, dos columnas (en orden de lectura y entrelazadas), página rotada,
// numeración impresa distinta de la física y un escaneo con ruido.
// Todo el contenido es ficticio. Los PDF se guardan en apps/web/e2e/fixtures.
import { createCanvas } from '@napi-rs/canvas';
import { PDFDocument, PDFFont, PDFPage, StandardFonts, degrees } from 'pdf-lib';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';

const out = join(__dirname, '..', '..', 'web', 'e2e', 'fixtures');

async function start() {
  const pdf = await PDFDocument.create();
  pdf.setCreationDate(new Date(0));
  pdf.setModificationDate(new Date(0));
  pdf.setProducer('legal-ai fixtures');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  return { pdf, font, bold };
}

function wrap(text: string, width: number) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if ((line + ' ' + word).trim().length > width) {
      lines.push(line);
      line = word;
    } else line = (line + ' ' + word).trim();
  }
  if (line) lines.push(line);
  return lines;
}

function paragraph(
  page: PDFPage,
  font: PDFFont,
  text: string,
  x: number,
  y: number,
  width = 80,
) {
  for (const line of wrap(text, width)) {
    page.drawText(line, { x, y, size: 11, font });
    y -= 16;
  }
  return y - 8;
}

async function save(file: string, pdf: PDFDocument) {
  writeFileSync(join(out, file), await pdf.save());
}

async function tabla() {
  const { pdf, font, bold } = await start();
  const page = pdf.addPage([595, 842]);
  page.drawText('ANEXO DE HONORARIOS (DOCUMENTO FICTICIO)', {
    x: 50,
    y: 790,
    size: 13,
    font: bold,
  });
  const rows = [
    ['Concepto', 'Monto', 'Vencimiento'],
    ['Honorarios de escritura', '$450.000', '10 de abril de 2026'],
    ['Gastos de certificacion', '$38.500', '15 de abril de 2026'],
    ['Sellado provincial', '$92.300', '30 de abril de 2026'],
  ];
  let y = 740;
  for (const [index, row] of rows.entries()) {
    row.forEach((cell, column) => {
      page.drawText(cell, {
        x: 55 + column * 170,
        y,
        size: 11,
        font: index === 0 ? bold : font,
      });
    });
    page.drawLine({
      start: { x: 50, y: y - 6 },
      end: { x: 545, y: y - 6 },
      thickness: 0.5,
    });
    y -= 26;
  }
  paragraph(
    page,
    font,
    'Los honorarios se abonaran en tres cuotas iguales segun el cronograma anterior.',
    50,
    y - 10,
  );
  await save('tabla-honorarios.pdf', pdf);
}

const COLUMN_LEFT =
  'PRIMERA: La prestadora brindara el servicio de limpieza de las oficinas con una frecuencia semanal y con personal propio debidamente asegurado.';
const COLUMN_RIGHT =
  'SEGUNDA: El deposito de garantia equivale a dos meses de alquiler y se restituye al finalizar la locacion sin intereses.';

async function columnas(file: string, interleaved: boolean) {
  const { pdf, font, bold } = await start();
  const page = pdf.addPage([595, 842]);
  page.drawText('CONTRATO A DOS COLUMNAS (DOCUMENTO FICTICIO)', {
    x: 50,
    y: 790,
    size: 13,
    font: bold,
  });
  const left = wrap(COLUMN_LEFT, 38);
  const right = wrap(COLUMN_RIGHT, 38);
  if (interleaved) {
    // Como muchos generadores: una línea de cada columna por vez.
    for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
      if (left[i]) page.drawText(left[i], { x: 50, y: 740 - i * 16, size: 11, font });
      if (right[i]) page.drawText(right[i], { x: 310, y: 740 - i * 16, size: 11, font });
    }
  } else {
    left.forEach((line, i) => page.drawText(line, { x: 50, y: 740 - i * 16, size: 11, font }));
    right.forEach((line, i) => page.drawText(line, { x: 310, y: 740 - i * 16, size: 11, font }));
  }
  await save(file, pdf);
}

async function rotada() {
  const { pdf, font, bold } = await start();
  const first = pdf.addPage([595, 842]);
  first.drawText('ACUERDO DE CONFIDENCIALIDAD (DOCUMENTO FICTICIO)', {
    x: 50,
    y: 790,
    size: 13,
    font: bold,
  });
  paragraph(first, font, 'PRIMERA: Las partes se obligan a mantener reserva sobre la informacion intercambiada.', 50, 740);
  const second = pdf.addPage([595, 842]);
  paragraph(
    second,
    font,
    'SEGUNDA: La clausula de confidencialidad rige por cinco anios luego de finalizado el contrato.',
    50,
    780,
  );
  second.setRotation(degrees(90));
  await save('pagina-rotada.pdf', pdf);
}

async function numeracion() {
  const { pdf, font, bold } = await start();
  const cover = pdf.addPage([595, 842]);
  cover.drawText('CONVENIO MARCO (DOCUMENTO FICTICIO) - CARATULA', {
    x: 50,
    y: 790,
    size: 13,
    font: bold,
  });
  const bodies = [
    'CLAUSULA QUINTA: Las partes acuerdan un periodo de prueba de sesenta dias corridos.',
    'CLAUSULA SEXTA: El plazo de preaviso para la rescision es de noventa dias corridos.',
    'CLAUSULA SEPTIMA: Las controversias se resolveran ante los tribunales ordinarios de la Ciudad de Ejemplo.',
  ];
  bodies.forEach((text, index) => {
    const page = pdf.addPage([595, 842]);
    paragraph(page, font, text, 50, 780);
    // Numeración impresa 7, 8, 9 aunque sean las páginas físicas 2, 3 y 4.
    page.drawText(`- ${7 + index} -`, { x: 290, y: 40, size: 10, font });
  });
  await save('numeracion-impresa.pdf', pdf);
}

/** Escaneo simulado: imagen sin texto, levemente girada y con ruido. No es un escaneo real. */
async function escaneo() {
  const canvas = createCanvas(1190, 1684);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f4f2ec';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((1.2 * Math.PI) / 180);
  ctx.translate(-canvas.width / 2, -canvas.height / 2);
  ctx.fillStyle = '#1b1b1b';
  ctx.font = '32px sans-serif';
  const lines = [
    'ACTA DE ENTREGA (ESCANEO SIMULADO, FICTICIO)',
    '',
    'PRIMERA: El contratista entrego las llaves del local',
    'el dia 12 de mayo de 2026.',
    '',
    'SEGUNDA: El monto de la garantia es de pesos',
    'ciento veinte mil ($120.000).',
  ];
  lines.forEach((line, i) => ctx.fillText(line, 100, 160 + i * 52));
  ctx.restore();
  // Ruido determinista (sin Math.random: regenerar no cambia los bytes).
  let seed = 7;
  for (let i = 0; i < 9000; i += 1) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const x = seed % canvas.width;
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const y = seed % canvas.height;
    ctx.fillStyle = `rgba(90,90,90,${0.05 + (seed % 20) / 100})`;
    ctx.fillRect(x, y, 2, 2);
  }
  const { pdf } = await start();
  const page = pdf.addPage([595, 842]);
  const image = await pdf.embedPng(canvas.toBuffer('image/png'));
  page.drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  await save('escaneo-simulado.pdf', pdf);
}

async function main() {
  mkdirSync(out, { recursive: true });
  await tabla();
  await columnas('dos-columnas-ordenadas.pdf', false);
  await columnas('dos-columnas-entrelazadas.pdf', true);
  await rotada();
  await numeracion();
  await escaneo();
}

void main();
