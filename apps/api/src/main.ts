import { NestFactory } from '@nestjs/core';
import { parse } from 'dotenv';
import { existsSync, readFileSync } from 'fs';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { JsonLogger } from './common/json-logger';
import { applyProfileDefaults } from './common/profiles';
import { assertRuntimeSecrets } from './common/runtime-secrets';

/** Variables del .env, con la misma regla que ConfigModule: el primer archivo gana. */
function readEnvFiles(paths: string[]) {
  const values: Record<string, string> = {};
  for (const path of paths) {
    if (!existsSync(path)) continue;
    for (const [key, value] of Object.entries(parse(readFileSync(path)))) {
      if (!(key in values)) values[key] = value;
    }
  }
  return values;
}

async function bootstrap() {
  applyProfileDefaults(process.env, readEnvFiles(['../../.env', '.env']));
  assertRuntimeSecrets();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: process.env.LOG_FORMAT === 'json' ? new JsonLogger() : undefined,
  });
  app.disable('x-powered-by');
  configureApp(app);
  await app.listen(process.env.PORT ?? 3001);
}
void bootstrap();
