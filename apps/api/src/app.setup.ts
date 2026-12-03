import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { csrfProtection } from './auth/csrf.middleware';
import { HttpExceptionFilter } from './common/http-exception.filter';

function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('Cache-Control', 'no-store');
  next();
}

/** Configuración común de main.ts y de las pruebas de integración. */
export function configureApp(app: INestApplication) {
  const origins = (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(
    ',',
  );
  app.use(securityHeaders);
  app.enableCors({ origin: origins, credentials: true });
  app.use(csrfProtection(origins));
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new HttpExceptionFilter());
}
