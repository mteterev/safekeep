import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Request, Response } from 'express';
export { ApiError, isUuid } from './api-error.ts';
import { ApiError } from './api-error.ts';

export function jsonObject(request: Request, body: unknown): Record<string, unknown> {
  if (!request.is('application/json')) throw new ApiError(415, 'Ожидается JSON');
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, 'Некорректный JSON');
  return body as Record<string, unknown>;
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (error instanceof ApiError) return response.status(error.status).json({ error: error.message });
    const status = error instanceof HttpException ? error.getStatus() : Number((error as { status?: number } | null)?.status);
    if (status === 400 || status === 413 || status === 404) {
      const message = status === 400 ? 'Некорректный JSON' : status === 413 ? 'Запрос слишком большой' : 'Страница не найдена';
      return response.status(status).json({ error: message });
    }
    console.error('Panel request failed', error instanceof Error ? error.name : 'UnknownError');
    return response.status(500).json({ error: 'Внутренняя ошибка панели' });
  }
}
