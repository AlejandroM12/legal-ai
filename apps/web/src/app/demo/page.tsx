import type { Metadata } from "next";
import { DemoApp } from "@/components/demo/demo-app";
import { PublicHeader } from "@/components/public-header";

export const metadata: Metadata = {
  title: "Demostración",
  description: "Recorrido con documentos ficticios y respuestas pregrabadas. No ejecuta ninguna IA.",
};

export default function DemoPage() {
  return (
    <div className="min-h-screen">
      <PublicHeader />
      <DemoApp />
    </div>
  );
}
