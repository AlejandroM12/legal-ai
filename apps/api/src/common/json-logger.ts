import { ConsoleLogger, LogLevel } from '@nestjs/common';

/**
 * Logs estructurados: una línea JSON por evento, para grep y herramientas.
 * Se activa con LOG_FORMAT=json. Nunca recibe texto de documentos ni preguntas:
 * los servicios solo registran identificadores, tiempos y mensajes de error.
 */
export class JsonLogger extends ConsoleLogger {
  protected printMessages(
    messages: unknown[],
    context = '',
    logLevel: LogLevel = 'log',
    writeStreamType: 'stdout' | 'stderr' = 'stdout',
  ) {
    for (const message of messages) {
      const line = JSON.stringify({
        time: new Date().toISOString(),
        level: logLevel,
        context,
        message: typeof message === 'string' ? message : message,
      });
      process[writeStreamType].write(`${line}\n`);
    }
  }
}
