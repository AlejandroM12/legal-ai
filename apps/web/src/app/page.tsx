import Link from "next/link";
import { PublicHeader } from "@/components/public-header";

const points = [
  {
    title: "Cita textual, no solo página",
    text: "Cada respuesta trae el fragmento exacto del documento. La API comprueba que esa frase exista en el texto indexado; si no existe, la descarta y se abstiene.",
  },
  {
    title: "Corre en tu computadora",
    text: "PostgreSQL, Qdrant y Ollama locales. Los documentos, las preguntas y los vectores no salen de esta máquina.",
  },
  {
    title: "Pensado para documentos en español",
    text: "Detecta cláusulas y artículos, lee escaneos con OCR en español y busca por significado y por palabras exactas.",
  },
];

const steps = [
  "Subí uno o varios PDF y esperá a que figuren como Listos.",
  "Preguntá en lenguaje natural o usá un análisis: fechas, partes, montos, cláusulas a revisar, comparación.",
  "Hacé clic en una cita para ver la página y la frase resaltada sin perder la conversación.",
];

export default function Home() {
  return (
    <div className="min-h-screen">
      <PublicHeader />
      <main className="mx-auto max-w-5xl px-4 pb-16">
        <p className="eyebrow mt-6">Análisis documental privado</p>
        <h1 className="mt-3 max-w-3xl text-4xl leading-tight sm:text-5xl">Preguntale a tus PDF legales y comprobá cada cita.</h1>
        <p className="muted mt-4 max-w-2xl text-lg">
          LegalAI responde con el texto exacto y la página de origen, y reconoce cuándo el documento no dice lo que preguntás. Todo se procesa en tu equipo.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link href="/register" className="btn btn-primary">
            Crear cuenta
          </Link>
          <Link href="/login" className="btn btn-secondary">
            Iniciar sesión
          </Link>
          <Link href="/demo" className="btn btn-ghost">
            Ver una demostración sin instalar
          </Link>
        </div>
        <p className="muted mt-3 max-w-2xl text-sm">
          La demostración usa documentos ficticios y respuestas pregrabadas con la app real: no ejecuta ninguna IA en tu navegador ni en un servidor.
        </p>

        <ul className="mt-14 grid gap-px overflow-hidden rounded border border-[var(--line)] bg-[var(--line)] md:grid-cols-3">
          {points.map((point) => (
            <li key={point.title} className="bg-[var(--surface)] p-5">
              <h2 className="text-xl">{point.title}</h2>
              <p className="muted mt-2 text-sm">{point.text}</p>
            </li>
          ))}
        </ul>

        <section className="mt-12 max-w-2xl" aria-labelledby="como">
          <h2 id="como" className="text-2xl">
            Cómo se usa
          </h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>

        <p className="muted mt-12 max-w-2xl text-sm">
          LegalAI es una herramienta de análisis de documentos: no reemplaza el consejo de un abogado ni garantiza conclusiones jurídicas. Con un modelo local y sin GPU, una pregunta puede tardar entre 15 y 60 segundos.
        </p>
      </main>
    </div>
  );
}
