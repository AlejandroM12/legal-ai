import { execFileSync } from 'child_process';
import { join } from 'path';
import { PageText } from './chunker';
import {
  extractPageLabel,
  joinItems,
  stripRepeatedLines,
  tidy,
} from './parser';

const root = join(__dirname, '..', '..');

/**
 * pdfjs-dist 6 es solo ESM y Jest no lo carga en su sandbox CommonJS. Se corre
 * el parser real en un proceso aparte (Node >= 22 hace require de ESM).
 */
function parse(
  name: string,
  options: object = {},
  env: Record<string, string> = {},
  dir = join(root, 'eval', 'fixtures'),
) {
  const script = [
    "require('ts-node/register/transpile-only');",
    "const { parsePdf } = require('./src/ingestion/parser');",
    `const file = ${JSON.stringify(join(dir, name))};`,
    `parsePdf(require('fs').readFileSync(file), ${JSON.stringify(options)})`,
    '  .then((pages) => console.log(JSON.stringify({ pages })))',
    '  .catch((error) => console.log(JSON.stringify({ error: error.message })))',
    "  .finally(() => require('./src/ingestion/ocr').stopOcr().then(() => process.exit(0)));",
  ].join(String.fromCharCode(10));
  const output = execFileSync(process.execPath, ['-e', script], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  return JSON.parse(
    output.trim().split(String.fromCharCode(10)).pop() as string,
  ) as {
    pages?: PageText[];
    error?: string;
  };
}

describe('parsePdf', () => {
  it('reads each physical page, keeps lines and detects the printed number', () => {
    const { pages } = parse('contrato-locacion.pdf');
    expect(pages?.map((page) => page.page)).toEqual([1, 2, 3]);
    expect(pages?.[1].text).toContain('TERCERA: Precio.');
    expect(
      pages?.[1].text.split(String.fromCharCode(10)).length,
    ).toBeGreaterThan(2);
    expect(pages?.map((page) => page.label)).toEqual(['1', '2', '3']);
    // El pie "Pagina 2 de 3" sale del texto: es numeración, no contenido.
    expect(pages?.[1].text).not.toContain('Pagina 2 de 3');
    expect(pages?.every((page) => page.ocr === false)).toBe(true);
  });

  it('reads a scanned page with local OCR and marks it', () => {
    const { pages, error } = parse('contrato-escaneado.pdf');
    expect(error).toBeUndefined();
    expect(pages?.[0].ocr).toBe(true);
    expect(pages?.[0].text).toContain('TERCERA');
    expect(pages?.[0].text.toLowerCase()).toContain('multa');
  }, 60_000);

  it('says what is missing when OCR data is not installed', () => {
    const { error } = parse(
      'contrato-escaneado.pdf',
      {},
      { OCR_LANG_PATH: join(root, 'no-existe') },
    );
    expect(error).toContain('npm run ocr:setup');
  }, 60_000);

  it('refuses a PDF with more pages than allowed', () => {
    expect(parse('contrato-locacion.pdf', { maxPages: 2 }).error).toContain(
      'máximo configurado es 2',
    );
  });
});

describe('diseños difíciles', () => {
  const layout = join(root, '..', 'web', 'e2e', 'fixtures');
  const nl = String.fromCharCode(10);

  it('lee las columnas una después de la otra aunque el archivo las entrelace', () => {
    const { pages } = parse('dos-columnas-entrelazadas.pdf', {}, {}, layout);
    const text = (pages?.[0].text ?? '').split(nl).join(' ');
    expect(text).toContain(
      'El deposito de garantia equivale a dos meses de alquiler y se restituye al finalizar',
    );
    expect(text).toContain(
      'brindara el servicio de limpieza de las oficinas con una frecuencia semanal',
    );
  });

  it('deja una tabla leída fila por fila', () => {
    const { pages } = parse('tabla-honorarios.pdf', {}, {}, layout);
    const lines = (pages?.[0].text ?? '').split(nl);
    expect(lines).toContain(
      'Honorarios de escritura $450.000 10 de abril de 2026',
    );
  });

  it('detecta la numeración impresa "- 8 -" y la distingue de la física', () => {
    const { pages } = parse('numeracion-impresa.pdf', {}, {}, layout);
    expect(pages?.map((page) => page.label)).toEqual([null, '7', '8', '9']);
  });
});

describe('extractPageLabel', () => {
  it.each([
    ['texto\n- 8 -', '8'],
    ['texto\n– 12 –', '12'],
    ['texto\n[4]', '4'],
    ['texto\nFolio 15', '15'],
    ['texto\nPágina 5 de 20', '5'],
    ['texto\n12', '12'],
    ['7\ntexto de la página', '7'],
    ['texto\n3 / 9', '3'],
  ])('finds the label in %j', (text, label) => {
    expect(extractPageLabel(text).label).toBe(label);
  });

  it('does not mistake a year or a figure inside the text for a label', () => {
    expect(extractPageLabel('Vence el\n2028').label).toBeNull();
    expect(extractPageLabel('El monto es 1500 pesos').label).toBeNull();
  });
});

describe('joinItems', () => {
  it('breaks lines when the vertical position changes', () => {
    const text = joinItems([
      { str: 'PRIMERA:', transform: [1, 0, 0, 1, 50, 700] },
      { str: 'Objeto', transform: [1, 0, 0, 1, 100, 700] },
      { str: 'SEGUNDA:', transform: [1, 0, 0, 1, 50, 680] },
    ]);
    expect(text).toBe('PRIMERA: Objeto\nSEGUNDA:');
  });
});

describe('stripRepeatedLines', () => {
  it('drops a header that repeats on most pages', () => {
    const pages = Array.from({ length: 5 }, (_, index) => ({
      page: index + 1,
      text: `ESTUDIO EJEMPLO - CONFIDENCIAL\nContenido propio ${index}`,
    }));
    const cleaned = stripRepeatedLines(pages);
    expect(cleaned[2].text).toBe('Contenido propio 2');
  });
});

describe('tidy', () => {
  it('collapses spaces and repeated blank lines', () => {
    expect(tidy('a   b\n\n\n\nc ')).toBe('a b\n\nc');
  });
});
