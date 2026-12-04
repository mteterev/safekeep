import type { DatabaseSource } from '@safekeep/engine/source.js';
import { ApiError } from '../../common/http.ts';
import { parseSource } from '../backups/sources.ts';
import type { S3Source } from '@safekeep/engine/engines/s3.js';

export { authority } from '@safekeep/engine/source.js';
export type { DatabaseSource, SqlSource, MongoSource, QdrantSource, ChromaSource } from '@safekeep/engine/source.js';
export type Source = DatabaseSource | S3Source;

export function parseDirectSource(value: unknown): Source {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'Укажите источник бэкапа');
  const { mode, ...source } = parseSource(value as Record<string, unknown>);
  if (mode !== 'direct') throw new ApiError(400, 'Выберите прямой источник для выполнения на панели');
  if (source.engine === 's3') return source;
  if (!('host' in source) || !source.host) throw new ApiError(400, 'Проверьте адрес источника');
  return source as DatabaseSource;
}
