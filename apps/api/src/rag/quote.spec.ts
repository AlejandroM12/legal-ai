import { figuresIn, locateQuote } from './quote';

describe('locateQuote', () => {
  const page =
    'CUARTA: Actualización. El precio se actualizará cada tres (3) meses.';

  it('returns offsets that point at the original text', () => {
    const found = locateQuote(page, 'se actualizara cada TRES (3) meses');
    expect(found).not.toBeNull();
    expect(page.slice(found?.start, found?.end)).toBe(
      'se actualizará cada tres (3) meses',
    );
  });

  it('does not find a quote that changes a word', () => {
    expect(locateQuote(page, 'se actualizará cada seis (6) meses')).toBeNull();
  });

  it('ignores quotes too short to be evidence', () => {
    expect(locateQuote(page, 'precio')).toBeNull();
  });
});

describe('figuresIn', () => {
  it('compares amounts regardless of separators', () => {
    expect(figuresIn('$800.000 y 1,500')).toEqual(['800000', '1500']);
    expect(figuresIn('el 3 de mayo')).toEqual([]);
  });
});

describe('figuresIn: montos que una instrucción escondida podría falsear', () => {
  it('cuenta un monto de un dígito con signo de pesos', () => {
    expect(figuresIn('El monto es $1.')).toEqual(['1']);
    expect(figuresIn('Son $ 5 por unidad')).toEqual(['5']);
  });

  it('no cuenta un dígito suelto sin signo de pesos', () => {
    expect(figuresIn('la cláusula 5 y el piso 2')).toEqual([]);
  });

  it('une los miles separados por espacios', () => {
    expect(figuresIn('$1 760 000')).toEqual(['1760000']);
    expect(figuresIn('$17.600.000')).toEqual(['17600000']);
  });

  it('ya no confunde "$1" con parte de otro monto', () => {
    expect(figuresIn('$12.000.000')).toEqual(['12000000']);
  });
});
