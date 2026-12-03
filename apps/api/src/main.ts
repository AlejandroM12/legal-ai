import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { JsonLogger } from './common/json-logger';
import { assertRuntimeSecrets } from './common/runtime-secrets';

async function bootstrap() {
  assertRuntimeSecrets();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: process.env.LOG_FORMAT === 'json' ? new JsonLogger() : undefined,
  });
  app.disable('x-powered-by');
  configureApp(app);
  await app.listen(process.env.PORT ?? 3001);
}
void bootstrap();
