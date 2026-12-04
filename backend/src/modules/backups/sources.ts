import { ApiError } from '../../common/api-error.ts';
import { parseSource as parse } from '@safekeep/engine/parse-source.js';

export function parseSource(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'Укажите источник бэкапа');
  try { return parse(value as Record<string, unknown>); }
  catch (error) { throw new ApiError(400, error instanceof Error ? error.message : 'Укажите источник бэкапа'); }
}
