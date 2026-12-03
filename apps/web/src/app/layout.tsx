import type { Metadata } from "next";
import { Source_Sans_3, Source_Serif_4 } from "next/font/google";
import "./globals.css";

const sans = Source_Sans_3({
  variable: "--font-sans",
  subsets: ["latin"],
});

const serif = Source_Serif_4({
  variable: "--font-serif",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "LegalAI — análisis documental privado", template: "%s · LegalAI" },
  description:
    "Subí PDFs legales, indexalos en tu computadora y preguntales con respuestas que citan el texto exacto y la página. Funciona con modelos locales.",
  applicationName: "LegalAI",
  openGraph: {
    title: "LegalAI — análisis documental privado",
    description: "Preguntas sobre tus PDF legales con citas textuales verificadas. Todo corre en tu computadora.",
    type: "website",
    locale: "es_AR",
  },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${sans.variable} ${serif.variable} h-full`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
