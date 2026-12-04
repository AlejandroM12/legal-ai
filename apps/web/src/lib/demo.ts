import { Citation, Verification } from "@/lib/types";

/**
 * Datos del modo demostración. Son respuestas REALES que la app generó una vez
 * (scripts/record-demo.mjs) y se guardaron: en la demo no se ejecuta ninguna IA.
 */
export interface DemoDocument {
  file: string;
  title: string;
  pages: number;
}

export interface DemoEntry {
  id: string;
  question: string;
  /** Archivos a los que se limitó la pregunta cuando se grabó. */
  files: string[];
  /** Segundos que tardó la respuesta cuando se grabó, en el equipo indicado. */
  recordedSeconds: number;
  answer: {
    content: string;
    abstained: boolean;
    verification: Verification | null;
    warnings: string[];
    citations: Citation[];
  };
}

export interface DemoData {
  recordedAt: string;
  chatModel: string;
  embeddingModel: string;
  hardware: string;
  commit: string;
  documents: DemoDocument[];
  entries: DemoEntry[];
}
