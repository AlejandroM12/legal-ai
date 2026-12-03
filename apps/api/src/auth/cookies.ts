import { Request, Response } from 'express';

export const ACCESS_COOKIE = 'la_access';
export const REFRESH_COOKIE = 'la_refresh';
export const CSRF_COOKIE = 'la_csrf';

export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;

/** Lee una cookie sin depender de cookie-parser. */
export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function base(secure: boolean) {
  return { sameSite: 'lax' as const, secure, path: '/' };
}

export function setSessionCookies(
  res: Response,
  tokens: { access: string; refresh: string; csrf: string },
  secure: boolean,
) {
  res.cookie(ACCESS_COOKIE, tokens.access, {
    ...base(secure),
    httpOnly: true,
    maxAge: ACCESS_TTL_SECONDS * 1000,
  });
  // El token de renovación solo viaja a /auth: ninguna otra ruta lo recibe.
  res.cookie(REFRESH_COOKIE, tokens.refresh, {
    ...base(secure),
    path: '/auth',
    httpOnly: true,
    maxAge: REFRESH_TTL_SECONDS * 1000,
  });
  // Legible por la web a propósito: se reenvía en un encabezado (doble envío).
  res.cookie(CSRF_COOKIE, tokens.csrf, {
    ...base(secure),
    httpOnly: false,
    maxAge: REFRESH_TTL_SECONDS * 1000,
  });
}

export function clearSessionCookies(res: Response, secure: boolean) {
  res.clearCookie(ACCESS_COOKIE, { ...base(secure), httpOnly: true });
  res.clearCookie(REFRESH_COOKIE, {
    ...base(secure),
    path: '/auth',
    httpOnly: true,
  });
  res.clearCookie(CSRF_COOKIE, { ...base(secure), httpOnly: false });
}
