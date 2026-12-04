import type { Metadata } from "next";
import { DemoApp } from "@/components/demo/demo-app";
import { PublicHeader } from "@/components/public-header";

export const metadata: Metadata = {
  title: "Demostración",
  description: "Recorrido con documentos ficticios y respuestas pregrabadas. No ejecuta ninguna IA.",
  openGraph: {
    title: "Demostración de LegalAI",
    description: "Respuestas reales pregrabadas, con la cita marcada sobre el PDF original. Documentos ficticios; no ejecuta ninguna IA.",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "LegalAI: respuesta con su cita marcada sobre el PDF original" }],
  },
};

export default function DemoPage() {
  return (
    <div className="min-h-screen">
      <PublicHeader />
      <DemoApp />
    </div>
  );
}
