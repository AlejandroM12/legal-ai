import type { NextConfig } from "next";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
const isProduction = process.env.NODE_ENV === "production";

/**
 * Despliegue público de solo la demostración (Vercel): se construye con NEXT_PUBLIC_DEMO_ONLY=1.
 * En ese modo no hay backend: todo lo que no sea la demo y sus archivos estáticos se redirige a /demo
 * (también la raíz), y la política de contenido no permite conectarse a ningún otro origen.
 */
const demoOnly = process.env.NEXT_PUBLIC_DEMO_ONLY === "1";

/**
 * Política de contenido: la app solo habla con su propia API, el PDF se
 * muestra desde un blob local y no se carga nada de terceros. Next necesita
 * estilos y scripts en línea; en desarrollo además `eval` para el recargado.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProduction ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${demoOnly ? "" : ` ${apiUrl}`}${isProduction ? "" : " ws: wss:"}`,
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  distDir: process.env.NEXT_DIST_DIR || ".next",
  experimental: { agentUpgrade: false },
  async redirects() {
    if (!demoOnly) return [];
    return [
      { source: "/", destination: "/demo", permanent: false },
      // Todo salvo la demo, los recursos de Next y los archivos públicos conocidos.
      { source: "/:path((?!demo|_next|pdfjs|icon\.svg|og\.png).+)", destination: "/demo", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
