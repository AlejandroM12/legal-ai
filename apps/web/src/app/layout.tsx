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
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "LegalAI: respuesta con su cita marcada sobre el PDF original" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "LegalAI — análisis documental privado",
    images: ["/og.png"],
  },
  // La demostración pública sí se puede indexar; una instalación local, no.
  robots: process.env.NEXT_PUBLIC_DEMO_ONLY === "1" ? { index: true, follow: true } : { index: false, follow: false },
  // URL absoluta para las vistas previas: la del sitio o, en Vercel, la de producción.
  ...(process.env.NEXT_PUBLIC_SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? { metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL) }
    : {}),
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${sans.variable} ${serif.variable} h-full`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
