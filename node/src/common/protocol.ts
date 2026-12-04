import { HttpException } from '@nestjs/common';

import { isCommandId as isId } from '@safekeep/engine/command-protocol.js';
export { isId };
export const apiError = (status: number, error: string) => new HttpException({ error }, status);

export type RecordValue = Record<string, unknown>;

export function object(input: unknown): RecordValue {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw apiError(400, 'invalid_message');
  return input as RecordValue;
}

export function identifier(value: unknown) {
  if (!isId(value)) throw apiError(400, 'invalid_id');
  return value;
}

export function publicError(error: unknown) {
  if (error instanceof HttpException) {
    const body = error.getResponse() as { error?: string };
    return { status: error.getStatus(), error: body.error ?? 'operation_failed' };
  }
  return { status: 500, error: 'operation_failed' };
}
