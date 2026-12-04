import { describe, expect, it } from '@jest/globals';
import {
  NO_VERIFIED_QUOTE,
  asksForOverview,
  extractAnswerText,
  groundAnswer,
  isAbstentionText,
  type EvidenceItem,
} from './grounding';

const evidence: EvidenceItem[] = [
  {
    documentId: 'doc',
    filename: 'contrato.pdf',
    page: 2,
    pageLabel: '2',
    chunkId: 'a',
    heading: 'TERCERA: Precio.',
    text: 'TERCERA: Precio. El alquiler mensual se fija en la suma de pesos ochocientos mil ($800.000), pagadero del 1 al 10 de cada mes.',
  },
  {
    documentId: 'doc',
    filename: 'contrato.pdf',
    page: 3,
    pageLabel: null,
    chunkId: 'b',
    heading: 'SÉPTIMA: Mora.',
    text: 'SÉPTIMA: Mora. La falta de pago en término generará un interés punitorio del 0,5% diario sobre el monto adeudado.',
  },
];

const raw = (value: unknown) => JSON.stringify(value);

describe('groundAnswer', () => {
  it('accepts a literal quote and takes page and document from the chunk', () => {
    const grounded = groundAnswer(
      raw({
        answer: 'El alquiler es de $800.000.',
        evidence: [
          {
            block: 1,
            quote:
              'el alquiler mensual se fija en la suma de pesos ochocientos mil ($800.000)',
          },
        ],
        abstained: false,
      }),
      evidence,
    );
    expect(grounded.abstained).toBe(false);
    expect(grounded.verification).toBe('verified');
    expect(grounded.citations).toHaveLength(1);
    expect(grounded.citations[0]).toMatchObject({ page: 2, chunkId: 'a' });
  });

  it('tolerates differences in accents, case and punctuation, not in words', () => {
    const ok = groundAnswer(
      raw({
        answer: 'Interés del 0,5% diario.',
        evidence: [
          {
            block: 2,
            quote: 'INTERES PUNITORIO DEL 0,5 % DIARIO sobre el monto adeudado',
          },
        ],
        abstained: false,
      }),
      evidence,
    );
    expect(ok.abstained).toBe(false);
    const changed = groundAnswer(
      raw({
        answer: 'Interés del 5% diario.',
        evidence: [
          {
            block: 2,
            quote: 'interés punitorio del 5% diario sobre el monto adeudado',
          },
        ],
        abstained: false,
      }),
      evidence,
    );
    expect(changed.abstained).toBe(true);
  });

  it('abstains when the quote is not in the block it points to', () => {
    // La cita existe, pero en el bloque 2: el modelo se equivocó de bloque.
    const grounded = groundAnswer(
      raw({
        answer: 'El interés es 0,5% diario.',
        evidence: [
          {
            block: 1,
            quote: 'interés punitorio del 0,5% diario sobre el monto adeudado',
          },
        ],
        abstained: false,
      }),
      evidence,
    );
    expect(grounded.abstained).toBe(true);
    expect(grounded.answer).toBe(NO_VERIFIED_QUOTE);
    expect(grounded.citations).toEqual([]);
  });

  it('abstains when the model cites a block that does not exist', () => {
    const grounded = groundAnswer(
      raw({
        answer: 'Figura en la página 99.',
        evidence: [
          {
            block: 9,
            quote: 'figura en la pagina noventa y nueve del documento',
          },
        ],
        abstained: false,
      }),
      evidence,
    );
    expect(grounded.abstained).toBe(true);
  });

  it('rejects quotes too short to prove anything', () => {
    const grounded = groundAnswer(
      raw({
        answer: 'Sí.',
        evidence: [{ block: 1, quote: 'mes' }],
        abstained: false,
      }),
      evidence,
    );
    expect(grounded.abstained).toBe(true);
  });

  it('keeps the valid citations and warns about the discarded ones', () => {
    const grounded = groundAnswer(
      raw({
        answer: 'Son $800.000.',
        evidence: [
          {
            block: 1,
            quote: 'pesos ochocientos mil ($800.000), pagadero del 1 al 10',
          },
          {
            block: 2,
            quote: 'una frase inventada que no figura en ningún lado',
          },
        ],
        abstained: false,
      }),
      evidence,
    );
    expect(grounded.citations).toHaveLength(1);
    expect(grounded.verification).toBe('partial');
    expect(grounded.warnings[0]).toContain('descartó');
  });

  it('flags figures in the answer that no citation contains', () => {
    const grounded = groundAnswer(
      raw({
        answer: 'El alquiler es de $950.000.',
        evidence: [
          {
            block: 1,
            quote: 'pesos ochocientos mil ($800.000), pagadero del 1 al 10',
          },
        ],
        abstained: false,
      }),
      evidence,
    );
    expect(grounded.abstained).toBe(false);
    // La cifra inventada además deja sin respaldo a toda la oración.
    expect(grounded.verification).toBe('inferred');
    expect(grounded.warnings.join(' ')).toContain('950000');
  });

  it('respects an abstention and survives unreadable output', () => {
    expect(
      groundAnswer(
        raw({
          answer: 'El documento no lo indica.',
          evidence: [],
          abstained: true,
        }),
        evidence,
      ).abstained,
    ).toBe(true);
    expect(groundAnswer('no es json', evidence).abstained).toBe(true);
  });

  it('uses the opening of the file only for an overview question', () => {
    expect(asksForOverview('¿De qué trata este pdf?')).toBe(true);
    expect(asksForOverview('¿Cuál es la cláusula de rescisión?')).toBe(false);
  });
});

describe('extractAnswerText', () => {
  it('reads the answer while the JSON is still arriving', () => {
    expect(extractAnswerText('{"ans')).toBe('');
    expect(extractAnswerText('{"answer":"El alqui')).toBe('El alqui');
    expect(
      extractAnswerText('{"answer":"Dice \\"hola\\"\\ny sigue","evidence":['),
    ).toBe('Dice "hola"\ny sigue');
    expect(extractAnswerText('{"answer":"Caf\\u00e9')).toBe('Café');
    expect(extractAnswerText('{"answer":"incompleto \\')).toBe('incompleto ');
  });
});

describe('isAbstentionText (ausencia dicha después de enumerar)', () => {
  it('trata como abstención "X e Y son las partes, pero no se menciona al garante"', () => {
    expect(
      isAbstentionText(
        'El locador y el locatario son las partes del contrato, pero no se menciona quién es el garante.',
      ),
    ).toBe(true);
  });

  it('no descarta una respuesta con cifras que además aclara algo', () => {
    expect(
      isAbstentionText(
        'El alquiler es de $800.000 mensuales. No se menciona la actualización.',
      ),
    ).toBe(false);
  });

  it('no confunde una respuesta afirmativa', () => {
    expect(isAbstentionText('El locatario es Pablo Muestra Ríos.')).toBe(false);
  });
});
