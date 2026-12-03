import { AnalysisResult, Citation } from "./types";

function cite(citation: Citation) {
  const page =
    citation.pageLabel && citation.pageLabel !== String(citation.page)
      ? `pág. ${citation.page} (impresa ${citation.pageLabel})`
      : `pág. ${citation.page}`;
  const heading = citation.heading ? `, ${citation.heading}` : "";
  return `> «${citation.quote}»\n> — ${citation.filename}, ${page}${heading}`;
}

/** Informe Markdown: cada punto conserva su cita textual y su página. */
export function analysisToMarkdown(result: AnalysisResult) {
  const lines = [
    `# ${result.title}`,
    "",
    `Documentos: ${result.documents.map((document) => document.filename).join(", ")}`,
    `Generado: ${new Date().toLocaleString("es-AR")}`,
    "",
    `_${result.disclaimer}_`,
    "",
  ];
  result.items.forEach((item, index) => {
    lines.push(`## ${index + 1}. ${item.label}`, "", item.detail, "");
    item.citations.forEach((citation) => lines.push(cite(citation), ""));
  });
  if (result.dropped > 0) {
    lines.push(
      `_Se descartaron ${result.dropped} punto(s) propuestos por el modelo por no tener una cita verificable en el texto._`,
    );
  }
  return lines.join("\n");
}

export function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
