import { PageText } from './chunker';

/**
 * Versión de la receta de indexado. Va en la firma del índice: al cambiarla, los
 * documentos indexados con la receta anterior figuran como "reindexar".
 *   ctx1: cada fragmento se indexa con el título y las partes del documento.
 */
export const INDEX_RECIPE = 'ctx1';

export const indexSignature = (embeddingSignature: string) =>
  `${embeddingSignature}|${INDEX_RECIPE}`;

const MAX_CONTEXT = 280;

/**
 * Identidad del documento: nombre del archivo y apertura de la primera página
 * (en un contrato, el título y las partes). Un fragmento de la cláusula quinta
 * no dice quién es el locatario; este contexto sí, y permite encontrarlo cuando
 * la pregunta nombra a una parte. Solo se indexa: no se muestra ni se cita.
 */
export function documentContext(filename: string, pages: PageText[]): string {
  const name = filename
    .replace(/\.pdf$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  const first = pages.find((page) => page.text.trim());
  const opening = (first?.text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' ')
    .slice(0, MAX_CONTEXT);
  return `${name}. ${opening}`.trim();
}
