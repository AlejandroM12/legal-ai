import { StreamEvent } from "./types";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
const CSRF_COOKIE = "la_csrf";

/** La sesión vive en cookies HttpOnly; JavaScript solo ve el token CSRF. */
function csrfToken() {
  if (typeof document === "undefined") return null;
  const match = document.cookie.split("; ").find((part) => part.startsWith(`${CSRF_COOKIE}=`));
  return match ? decodeURIComponent(match.slice(CSRF_COOKIE.length + 1)) : null;
}

async function failure(response: Response): Promise<Error> {
  const payload = (await response.json().catch(() => null)) as { message?: string | string[] } | null;
  const message = Array.isArray(payload?.message) ? payload.message.join(", ") : payload?.message;
  return new Error(message || `Error ${response.status}`);
}

function withCsrf(method: string | undefined, headers: Headers) {
  const verb = (method ?? "GET").toUpperCase();
  if (verb !== "GET" && verb !== "HEAD") {
    const token = csrfToken();
    if (token) headers.set("x-csrf-token", token);
  }
  return headers;
}

/** Estos endpoints emiten o cierran la sesión: un 401 ahí no se resuelve renovando. */
const SESSION_ENDPOINTS = /^\/auth\/(login|register|refresh|logout)$/;

let refreshing: Promise<boolean> | null = null;

/** Renueva la sesión una sola vez aunque varias peticiones fallen a la vez. */
function renewSession() {
  refreshing ??= fetch(`${API_URL}/auth/refresh`, {
    method: "POST",
    credentials: "include",
    headers: withCsrf("POST", new Headers()),
  })
    .then((response) => response.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/** fetch con cookies, CSRF y un reintento tras renovar la sesión si el acceso venció. */
async function send(path: string, options: RequestInit, headers: Headers) {
  const attempt = () =>
    fetch(`${API_URL}${path}`, {
      ...options,
      credentials: "include",
      headers: withCsrf(options.method, new Headers(headers)),
    });
  const response = await attempt();
  if (response.status !== 401 || SESSION_ENDPOINTS.test(path)) return response;
  return (await renewSession()) ? attempt() : response;
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  const response = await send(path, options, headers);
  if (!response.ok) throw await failure(response);
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

/** Descarga un archivo autenticado y devuelve una URL local para mostrarlo. */
export async function apiObjectUrl(path: string): Promise<string> {
  const response = await send(path, {}, new Headers());
  if (!response.ok) throw await failure(response);
  return URL.createObjectURL(await response.blob());
}

/** Descarga un archivo autenticado como bytes (para abrirlo con pdf.js). */
export async function apiBytes(path: string): Promise<Uint8Array> {
  const response = await send(path, {}, new Headers());
  if (!response.ok) throw await failure(response);
  return new Uint8Array(await response.arrayBuffer());
}

export async function logout() {
  await fetch(`${API_URL}/auth/logout`, {
    method: "POST",
    credentials: "include",
    headers: withCsrf("POST", new Headers()),
  }).catch(() => undefined);
}

/**
 * Lee una respuesta NDJSON (un evento por línea). Abortar `signal` cierra la
 * conexión, y la API cancela la generación en el modelo.
 */
export async function apiStream(
  path: string,
  body: unknown,
  onEvent: (event: StreamEvent) => void,
  signal: AbortSignal,
) {
  const response = await send(
    path,
    { method: "POST", body: JSON.stringify(body), signal },
    new Headers({ "content-type": "application/json" }),
  );
  if (!response.ok || !response.body) throw await failure(response);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    pending += decoder.decode(value, { stream: true });
    let newline = pending.indexOf("\n");
    while (newline >= 0) {
      const line = pending.slice(0, newline).trim();
      pending = pending.slice(newline + 1);
      if (line) onEvent(JSON.parse(line) as StreamEvent);
      newline = pending.indexOf("\n");
    }
  }
}
