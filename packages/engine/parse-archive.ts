import { isArchiveFile, type Archive } from './archive-format.ts';

export function parseArchive(value: unknown): Archive {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid_archive');
  const { file, bytes, sha256 } = value as Record<string, unknown>;
  if (!isArchiveFile(file) || typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes <= 0 ||
      typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)) throw new Error('invalid_archive');
  return { file, bytes, sha256 };
}
