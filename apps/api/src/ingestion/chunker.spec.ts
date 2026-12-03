import { chunkPages, headingOf, splitUnits } from './chunker';

const contract = [
  'CONTRATO DE LOCACION DE VIVIENDA',
  'Entre Marta Ejemplo, en adelante LA LOCADORA, y Pablo Muestra, en adelante EL LOCATARIO, se celebra el presente contrato.',
  'PRIMERA: Objeto. La locadora da en locacion el inmueble destinado a vivienda.',
  'SEGUNDA: Plazo. El contrato tendra una duracion de treinta y seis (36) meses.',
  'TERCERA: Precio. El alquiler mensual se fija en pesos ochocientos mil ($800.000).',
].join('\n');

describe('chunkPages', () => {
  it('splits long pages and keeps page numbers with overlap', () => {
    const text = 'abcde '.repeat(30);
    const chunks = chunkPages([{ page: 3, text }], 40, 10);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.page === 3)).toBe(true);
    expect(chunks.every((chunk) => chunk.text.length <= 40)).toBe(true);
    expect(chunks.map((chunk) => chunk.chunkIndex)).toEqual(
      chunks.map((_, index) => index),
    );
  });

  it('skips empty pages', () => {
    expect(
      chunkPages(
        [
          { page: 1, text: '   ' },
          { page: 2, text: 'clausula' },
        ],
        100,
        10,
      ),
    ).toEqual([{ page: 2, chunkIndex: 0, text: 'clausula', heading: null }]);
  });

  it('never mixes two clauses in one chunk', () => {
    const chunks = chunkPages([{ page: 1, text: contract }], 1200, 150);
    const price = chunks.find((chunk) => chunk.text.includes('800.000'));
    expect(price?.heading).toBe('TERCERA: Precio.');
    expect(price?.text.startsWith('TERCERA:')).toBe(true);
    expect(price?.text).not.toContain('SEGUNDA');
    const term = chunks.find((chunk) => chunk.text.includes('treinta y seis'));
    expect(term?.heading).toBe('SEGUNDA: Plazo.');
    expect(term?.text).not.toContain('TERCERA');
  });

  it('attaches a loose title line to the paragraph that follows', () => {
    const chunks = chunkPages([{ page: 1, text: contract }], 1200, 150);
    expect(
      chunks[0].text.startsWith('CONTRATO DE LOCACION DE VIVIENDA Entre'),
    ).toBe(true);
  });

  it('splits an oversized clause by sentences without cutting words', () => {
    const sentence =
      'La parte obligada deberá cumplir con lo pactado en tiempo y forma.';
    const text = `CLAUSULA DECIMA: Obligaciones. ${Array(8).fill(sentence).join(' ')}`;
    const chunks = chunkPages([{ page: 4, text }], 200, 60);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((chunk) => chunk.text.length <= 200)).toBe(true);
    expect(
      chunks.every((chunk) => chunk.heading?.startsWith('CLAUSULA DECIMA')),
    ).toBe(true);
  });
});

describe('headingOf', () => {
  it.each([
    ['ARTÍCULO 12. Vigencia de la norma', 'ARTÍCULO 12.'],
    ['CLÁUSULA TERCERA: Precio', 'CLÁUSULA TERCERA: Precio'],
    ['Artículo 5° - Plazo', 'Artículo 5° - Plazo'],
    ['1.2 Alcance del servicio', '1.2 Alcance del servicio'],
    ['II. Hechos', 'II. Hechos'],
  ])('recognizes %s', (line, expected) => {
    expect(headingOf(line)).toBe(expected);
  });

  it('does not mistake prose for a heading', () => {
    expect(headingOf('la segunda parte del contrato indica')).toBeNull();
    expect(headingOf('Se resolvió fijar las expensas en 50.000')).toBeNull();
  });
});

describe('splitUnits', () => {
  it('joins wrapped lines of a paragraph and separates clauses', () => {
    const units = splitUnits(
      'PRIMERA: Objeto. Una frase\nque sigue en otra línea.\nSEGUNDA: Plazo. Otra.',
    );
    expect(units.map((unit) => unit.text)).toEqual([
      'PRIMERA: Objeto. Una frase que sigue en otra línea.',
      'SEGUNDA: Plazo. Otra.',
    ]);
  });
});
