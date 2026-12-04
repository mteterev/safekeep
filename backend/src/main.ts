import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { json, type NextFunction, type Request, type Response } from 'express';
import { AppModule } from './app.module.ts';
import { ApiExceptionFilter } from './common/http.ts';

process.umask(0o077);
const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
app.use((request: Request, response: Response, next: NextFunction) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method) && request.get('Sec-Fetch-Site') === 'cross-site') {
    response.status(403).json({ error: 'Запрос с другого сайта отклонён' });
    return;
  }
  next();
});
app.use(json({ limit: '16kb' }));
app.useGlobalFilters(new ApiExceptionFilter());
app.set('trust proxy', 1);
app.enableShutdownHooks();
await app.listen(8787, process.argv.includes('--loopback') ? '127.0.0.1' : '0.0.0.0');
