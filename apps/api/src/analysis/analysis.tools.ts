export type AnalysisToolId =
  | 'summary'
  | 'dates'
  | 'parties'
  | 'amounts'
  | 'clauses'
  | 'risks'
  | 'timeline'
  | 'compare';

export interface AnalysisTool {
  id: AnalysisToolId;
  title: string;
  description: string;
  /** Búsquedas que traen la evidencia relevante (semántica + textual). */
  queries: string[];
  /** Incluye también el comienzo de cada documento. */
  opening?: boolean;
  /** Necesita al menos dos documentos. */
  needsMany?: boolean;
  task: string;
}

export const ANALYSIS_TOOLS: AnalysisTool[] = [
  {
    id: 'summary',
    title: 'Resumen ejecutivo',
    description: 'Puntos principales del documento, cada uno con su cita.',
    queries: [
      'objeto del documento y partes',
      'plazo y vigencia',
      'precio, monto y obligaciones principales',
      'rescisión, resolución y penalidades',
    ],
    opening: true,
    task: 'Resumí el documento en entre 4 y 8 puntos. label es el tema (por ejemplo "Objeto", "Plazo", "Precio") y detail es una oración que lo resume.',
  },
  {
    id: 'dates',
    title: 'Fechas y vencimientos',
    description: 'Fechas, plazos y vencimientos que menciona el documento.',
    queries: [
      'fecha plazo vencimiento vigencia',
      'día mes año de inicio y de finalización',
      'plazo de pago en días',
      'notificación preaviso con días de anticipación',
    ],
    task: 'Listá cada fecha, plazo o vencimiento. label es qué representa (por ejemplo "Vencimiento del contrato") y detail es la fecha o el plazo tal como figura.',
  },
  {
    id: 'parties',
    title: 'Partes involucradas',
    description: 'Personas y entidades que intervienen y su rol.',
    queries: [
      'partes comparecientes con domicilio, DNI o CUIT',
      'locador locatario vendedor comprador contratante',
      'representante apoderado firmante',
    ],
    opening: true,
    task: 'Listá cada persona o entidad que interviene. label es su rol y detail es el nombre y los datos de identificación que figuren, sin agregar ninguno.',
  },
  {
    id: 'amounts',
    title: 'Montos y obligaciones',
    description: 'Importes, pagos, intereses y obligaciones económicas.',
    queries: [
      'precio, monto o suma en pesos o dólares',
      'forma y fecha de pago, cuotas, intereses por mora',
      'depósito en garantía, indemnización, multa o penalidad',
    ],
    task: 'Listá cada monto u obligación de pago. label es el concepto (por ejemplo "Alquiler mensual") y detail es el importe y la condición, tal como figuran.',
  },
  {
    id: 'clauses',
    title: 'Cláusulas relevantes',
    description: 'Cláusulas de rescisión, garantías, jurisdicción y similares.',
    queries: [
      'rescisión, resolución y terminación del contrato',
      'confidencialidad, exclusividad y cesión',
      'jurisdicción, competencia y tribunales',
      'garantía, fianza y responsabilidad',
    ],
    task: 'Identificá las cláusulas más relevantes para entender los derechos y obligaciones. label es el título o tema de la cláusula y detail resume qué establece, sin interpretarla jurídicamente.',
  },
  {
    id: 'risks',
    title: 'Cláusulas a revisar',
    description:
      'Cláusulas que podrían requerir atención (penalidades, plazos cortos, obligaciones unilaterales).',
    queries: [
      'penalidad, multa, indemnización e intereses punitorios',
      'renovación automática y prórroga',
      'rescisión unilateral y preaviso',
      'exclusión o limitación de responsabilidad',
    ],
    task: 'Señalá cláusulas que merecen una lectura atenta porque imponen cargas, plazos o consecuencias relevantes a alguna parte. label es la cláusula y detail explica en una oración qué establece y por qué conviene revisarla, usando solo lo que dice el texto. No cites leyes ni des opiniones jurídicas.',
  },
  {
    id: 'timeline',
    title: 'Cronología',
    description: 'Hechos y fechas ordenados en el tiempo.',
    queries: [
      'fecha de celebración, inicio y finalización',
      'hechos ocurridos con fecha',
      'plazos y vencimientos sucesivos',
    ],
    task: 'Armá una cronología. Cada item es un hecho con fecha: label es la fecha tal como figura y detail es el hecho. Ordená de la fecha más antigua a la más reciente.',
  },
  {
    id: 'compare',
    title: 'Comparar documentos',
    description:
      'Diferencias, coincidencias y posibles contradicciones entre dos o más documentos.',
    queries: [
      'partes y objeto',
      'precio, monto y forma de pago',
      'plazo, vigencia y vencimiento',
      'rescisión, penalidades y obligaciones',
    ],
    needsMany: true,
    task: 'Compará los documentos. label es el tema (por ejemplo "Precio") y detail describe en una oración qué coincide, qué cambia o qué se contradice entre los documentos, nombrando cada archivo. Cada item necesita citas de al menos dos documentos distintos.',
  },
];

export function toolById(id: string) {
  return ANALYSIS_TOOLS.find((tool) => tool.id === id);
}

export const ANALYSIS_DISCLAIMER =
  'Análisis automático del contenido de los documentos. No es asesoramiento jurídico ni garantiza conclusiones legales: verificá cada punto contra la cita y consultá a un profesional.';
