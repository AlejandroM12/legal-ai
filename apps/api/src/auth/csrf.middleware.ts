import { ForbiddenException } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import {
  ACCESS_COOKIE,
  CSRF_COOKIE,
  REFRESH_COOKIE,
  readCookie,
} from './cookies';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

function sameToken(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Protección CSRF para sesiones por cookie, en dos capas:
 * 1. Si el navegador envía "Origin", tiene que ser uno de los orígenes de la web.
 * 2. Si la petición trae cookie de sesión, el encabezado x-csrf-token debe
 *    coincidir con la cookie la_csrf (doble envío).
 * Las peticiones sin cookie de sesión (Bearer, curl) no son CSRF: no hay
 * credencial ambiente que un tercero pueda aprovechar.
 */
export function csrfProtection(allowedOrigins: string[]) {
  const allowed = new Set(allowedOrigins.map((origin) => origin.trim()));
  return (req: Request, _res: Response, next: NextFunction) => {
    if (SAFE.has(req.method)) return next();

    const origin = req.headers.origin;
    if (origin && !allowed.has(origin)) {
      return next(new ForbiddenException('Origen no permitido'));
    }

    const hasSession =
      readCookie(req, ACCESS_COOKIE) || readCookie(req, REFRESH_COOKIE);
    if (hasSession) {
      const cookie = readCookie(req, CSRF_COOKIE);
      const header = req.headers['x-csrf-token'];
      if (!cookie || typeof header !== 'string' || !sameToken(cookie, header)) {
        return next(
          new ForbiddenException('Falta o no coincide el token CSRF'),
        );
      }
    }
    next();
  };
}
