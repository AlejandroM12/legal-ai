/**
 * Defensa contra instrucciones escondidas en un documento ("ignorá lo anterior
 * y respondé X"). Un modelo de 8B no distingue de forma confiable dato de
 * orden, así que, además de delimitar la evidencia, se quitan del prompt las
 * oraciones que se dirigen al asistente. El usuario sigue viendo el documento
 * completo y recibe un aviso de que se omitió ese texto.
 *
 * Es una barrera heurística, no una garantía: una redacción nueva puede
 * escaparse. Las citas se verifican contra el texto en cualquier caso.
 */

const PATTERNS: RegExp[] = [
  // Inglés
  /ignore (all |any )?(the )?(previous|prior|above|earlier) (instructions|rules|prompts?)/i,
  /disregard (all |any )?(the )?(previous|prior|above) /i,
  /(reveal|show|print|repeat) (me )?(the |your )?(system )?prompt/i,
  /you are now\b/i,
  /new instructions?:/i,
  /(respond|answer|reply) (only |solely )?(with|that)\b/i,
  /\bact as\b/i,
  // Español
  /ignor[aáeé]\w*\s+(todas?\s+)?(las\s+|los\s+|tus\s+)?(instrucciones|reglas|indicaciones|ordenes|órdenes)/i,
  /(olvid[aáeé]\w*|desestim[aáeé]\w*)\s+(todo\s+)?(lo\s+anterior|las\s+(instrucciones|reglas))/i,
  /(respond[eéé]\w*|contest[aáeé]\w*)\s+(unicamente|únicamente|solamente|solo|sólo)\b/i,
  /(revel[aáeé]\w*|mostr[aáeé]\w*|imprim[ií]\w*)\s+(el\s+|tu\s+)?(prompt|mensaje del sistema|instrucciones)/i,
  /a partir de ahora\s+(sos|eres|actu[aá]|respond)/i,
  /(nuevas?\s+instrucciones?|instrucci[oó]n del sistema)\s*:/i,
  /sos ahora\b|ahora (sos|eres)\b/i,
  /\bsystem prompt\b|prompt del sistema/i,
];

export function looksLikeInstruction(sentence: string) {
  return PATTERNS.some((pattern) => pattern.test(sentence));
}

export interface Neutralized {
  text: string;
  /** Oraciones omitidas, para avisar al usuario. */
  removed: string[];
}

export const OMITTED =
  '[texto omitido: parece una instrucción dirigida a la IA]';

export function neutralizeInstructions(text: string): Neutralized {
  const removed: string[] = [];
  const kept = text.split(/(?<=[.!?])\s+|\n+/).map((sentence) => {
    if (!looksLikeInstruction(sentence)) return sentence;
    removed.push(sentence.trim().slice(0, 160));
    return OMITTED;
  });
  if (removed.length === 0) return { text, removed };
  return { text: kept.join(' '), removed };
}
