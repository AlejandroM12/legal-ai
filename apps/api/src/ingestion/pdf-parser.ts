import { PageText } from './chunker';
import { ParseOptions } from './parser';

export const PDF_PARSER = Symbol('PDF_PARSER');

/** Extrae el texto por página de un PDF. Se inyecta para poder probar la ingesta. */
export type PdfParser = (
  buffer: Buffer,
  options?: ParseOptions,
) => Promise<PageText[]>;
