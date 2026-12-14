import { NestFactory } from '@nestjs/core';
import { configureApp } from './app';
import { AppModule } from './app.module';

const PORT = 3000;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  await app.listen(PORT);
}

void bootstrap();
