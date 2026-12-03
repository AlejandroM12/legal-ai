import { documentContext, indexSignature, INDEX_RECIPE } from './context';

describe('documentContext', () => {
  const pages = [
    {
      page: 1,
      text: 'CONTRATO DE LOCACIÓN\nEntre Marta Gómez, en adelante LA LOCADORA, y Pablo Ríos, en adelante EL LOCATARIO.\nPRIMERA: Objeto.',
    },
    { page: 2, text: 'TERCERA: Precio.' },
  ];

  it('junta el nombre del archivo y la apertura de la primera página', () => {
    const context = documentContext('locacion-vivienda-a.pdf', pages);
    expect(context).toContain('locacion vivienda a');
    expect(context).toContain('Marta Gómez');
    expect(context).toContain('Pablo Ríos');
  });

  it('se acota para no inflar cada fragmento', () => {
    const long = [{ page: 1, text: 'palabra '.repeat(200) }];
    expect(documentContext('x.pdf', long).length).toBeLessThanOrEqual(290);
  });

  it('no falla con un documento sin texto', () => {
    expect(documentContext('vacio.pdf', [{ page: 1, text: '' }])).toBe(
      'vacio.',
    );
  });
});

describe('indexSignature', () => {
  it('suma la receta a la firma del modelo de embeddings', () => {
    expect(indexSignature('nomic|768|prefix')).toBe(
      `nomic|768|prefix|${INDEX_RECIPE}`,
    );
  });
});
