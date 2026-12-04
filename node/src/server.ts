import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.ts';

process.umask(0o077);
const app = await NestFactory.create(AppModule);
app.enableShutdownHooks();
await app.listen(8788, '0.0.0.0');
