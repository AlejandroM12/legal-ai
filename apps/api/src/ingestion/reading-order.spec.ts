import { PositionedItem, readingOrder } from './reading-order';

const W = 595;
const item = (text: string, x: number, y: number, width?: number) => ({
  text,
  x,
  y,
  width: width ?? text.length * 5.3,
});

const texts = (items: PositionedItem[], order: number[]) =>
  order.map((index) => items[index].text);

describe('readingOrder', () => {
  it('lee una columna y después la otra cuando el archivo las entrelaza', () => {
    const items = [
      item('CONTRATO A DOS COLUMNAS (TITULO)', 50, 790),
      item('izq 1 con texto largo de columna uno', 50, 740),
      item('der 1 con texto largo de columna dos', 310, 740),
      item('izq 2 con texto largo de columna uno', 50, 724),
      item('der 2 con texto largo de columna dos', 310, 724),
      item('izq 3 con texto largo de columna uno', 50, 708),
      item('der 3 con texto largo de columna dos', 310, 708),
      item('izq 4 con texto largo de columna uno', 50, 692),
      item('der 4 con texto largo de columna dos', 310, 692),
      item('Pie de página', 250, 40),
    ];
    const order = readingOrder(items, W);
    expect(texts(items, order).map((t) => t.slice(0, 5))).toEqual([
      'CONTR',
      'izq 1',
      'izq 2',
      'izq 3',
      'izq 4',
      'der 1',
      'der 2',
      'der 3',
      'der 4',
      'Pie d',
    ]);
  });

  it('no toca un texto que ya está en orden de columnas', () => {
    const items = [
      item('izq 1 con texto largo de columna uno', 50, 740),
      item('izq 2 con texto largo de columna uno', 50, 724),
      item('izq 3 con texto largo de columna uno', 50, 708),
      item('izq 4 con texto largo de columna uno', 50, 692),
      item('der 1 con texto largo de columna dos', 310, 740),
      item('der 2 con texto largo de columna dos', 310, 724),
      item('der 3 con texto largo de columna dos', 310, 708),
      item('der 4 con texto largo de columna dos', 310, 692),
    ];
    expect(readingOrder(items, W)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('no reordena una tabla: las celdas se leen fila por fila', () => {
    const rows = [
      ['Concepto', 'Monto', 'Vencimiento'],
      ['Honorarios de escritura', '$450.000', '10 de abril de 2026'],
      ['Gastos de certificacion', '$38.500', '15 de abril de 2026'],
      ['Sellado provincial', '$92.300', '30 de abril de 2026'],
    ];
    const items = rows.flatMap((row, r) =>
      row.map((cell, c) => item(cell, 55 + c * 170, 740 - r * 26)),
    );
    expect(readingOrder(items, W)).toEqual(items.map((_, i) => i));
  });

  it('no toca una página de una sola columna', () => {
    const items = Array.from({ length: 12 }, (_, i) =>
      item(
        'línea de texto corrido que ocupa casi todo el ancho de la hoja',
        50,
        780 - i * 16,
        480,
      ),
    );
    expect(readingOrder(items, W)).toEqual(items.map((_, i) => i));
  });

  it('devuelve el orden original cuando hay pocos fragmentos', () => {
    const items = [item('a', 50, 700), item('b', 310, 700)];
    expect(readingOrder(items, W)).toEqual([0, 1]);
  });
});
