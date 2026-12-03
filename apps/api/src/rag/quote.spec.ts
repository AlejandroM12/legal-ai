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
