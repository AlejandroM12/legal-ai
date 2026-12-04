import { assessSupport } from './support';

const contrato =
  'CLÁUSULA TERCERA: El precio mensual es de $800.000. El locatario no podrá subalquilar, salvo autorización escrita del locador.';

function check(
  answer: string,
  quote: string,
  question = '¿Cuál es el precio?',
) {
  return assessSupport({
    question,
    answer,
    citations: [{ quote, text: contrato, documentId: 'd1' }],
    retrieved: [{ text: contrato }],
  });
}

describe('assessSupport', () => {
  it('no avisa cuando la respuesta repite lo que dice la cita', () => {
    const report = check(
      'El precio mensual es de $800.000.',
      'El precio mensual es de $800.000.',
    );
    expect(report.unsupported).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.coverage).toBeGreaterThan(0.9);
  });

  it('marca como deducción la oración que las citas no cubren', () => {
    const report = check(
      'El precio mensual es de $800.000. Además, el locador puede rescindir el contrato sin preaviso en cualquier momento.',
      'El precio mensual es de $800.000.',
    );
    expect(report.unsupported).toHaveLength(1);
    expect(report.unsupported[0]).toMatch(/rescindir/);
  });

  it('avisa de una excepción de la oración citada que la cita corta', () => {
    const report = check(
      'El locatario no podrá subalquilar.',
      'El locatario no podrá subalquilar',
      '¿Puede subalquilar?',
    );
    expect(report.warnings.join(' ')).toMatch(/condición o excepción/);
  });

  it('avisa si la respuesta afirma lo que la cita niega', () => {
    const report = check(
      'El locatario puede subalquilar el inmueble libremente.',
      'El locatario no podrá subalquilar',
      '¿Puede subalquilar?',
    );
    expect(report.warnings.join(' ')).toMatch(/negación/);
  });

  it('avisa de una cláusula que no se recuperó', () => {
    const report = check(
      'Según la cláusula décima, el precio mensual es de $800.000.',
      'El precio mensual es de $800.000.',
    );
    expect(report.warnings.join(' ')).toMatch(/cláusula décima/i);
  });

  it('no avisa de una cláusula que sí está en lo recuperado', () => {
    const report = check(
      'Según la cláusula tercera, el precio mensual es de $800.000.',
      'El precio mensual es de $800.000.',
    );
    expect(report.warnings.join(' ')).not.toMatch(
      /no aparece en los fragmentos/,
    );
  });

  it('avisa de un nombre o un mes que las citas no contienen', () => {
    const report = check(
      'Juan Pérez paga $800.000 mensuales desde marzo.',
      'El precio mensual es de $800.000.',
    );
    const text = report.warnings.join(' ');
    expect(text).toMatch(/juan/);
    expect(text).toMatch(/marzo/);
  });

  it('avisa de un nombre suelto a mitad de oración que las citas no contienen', () => {
    const report = check(
      'Según lo pactado, el pago le corresponde a Gonzalez cada mes.',
      'El precio mensual es de $800.000.',
    );
    expect(report.warnings.join(' ')).toMatch(/gonzalez/);
  });

  it('avisa de cifras distintas entre documentos citados', () => {
    const report = assessSupport({
      question: '¿Cuál es el precio?',
      answer: 'El precio es de $800.000, luego de $900.000.',
      citations: [
        {
          quote: 'El precio mensual es de $800.000.',
          text: contrato,
          documentId: 'a',
        },
        {
          quote: 'El nuevo precio mensual será de $900.000.',
          text: 'x',
          documentId: 'b',
        },
      ],
      retrieved: [{ text: contrato }],
    });
    expect(report.warnings.join(' ')).toMatch(/cifras distintas/);
  });
});

describe('assessSupport: la pregunta nombra a una parte', () => {
  const quote = 'El alquiler mensual se fija en $800.000.';
  const base = {
    question:
      'Para el inquilino Romina Ejemplo Muestra, ¿cuánto se paga por mes?',
    answer: 'Se pagan $800.000 por mes.',
    retrieved: [{ text: quote }],
  };

  it('avisa si las citas salen de un documento que no menciona a esa parte', () => {
    const report = assessSupport({
      ...base,
      citations: [
        {
          quote,
          text: quote,
          documentId: 'otro',
          filename: 'locacion-vivienda-b.pdf',
          context: 'locacion vivienda b. Entre Hernán Prueba y Pablo Muestra',
        },
      ],
    });
    expect(report.warnings.join(' ')).toMatch(/Romina Ejemplo Muestra/);
    expect(report.warnings.join(' ')).toMatch(/otro documento/);
  });

  it('no avisa si el nombre figura en el contexto del documento citado', () => {
    const report = assessSupport({
      ...base,
      citations: [
        {
          quote,
          text: quote,
          documentId: 'a',
          filename: 'locacion-vivienda-a.pdf',
          context:
            'locacion vivienda a. Entre Marta Gómez y Romina Ejemplo Muestra, en adelante EL LOCATARIO',
        },
      ],
    });
    expect(report.warnings.join(' ')).not.toMatch(/nombra a/);
  });

  it('no avisa cuando la pregunta no nombra a nadie', () => {
    const report = assessSupport({
      ...base,
      question: '¿Cuánto se paga por mes?',
      citations: [{ quote, text: quote, documentId: 'a' }],
    });
    expect(report.warnings.join(' ')).not.toMatch(/nombra a/);
  });
});
