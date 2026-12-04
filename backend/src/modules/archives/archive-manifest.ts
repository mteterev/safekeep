import type { Prisma } from '#prisma-client';

export type ArchiveManifest = Prisma.InputJsonObject & { file: string; bytes: number; sha256: string; createdAt: string };

export function parseManifest(value: unknown): ArchiveManifest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { file, bytes, sha256, createdAt } = value as Record<string, unknown>;
  if (typeof file !== 'string' || !/^backup\.[a-z.]+$/.test(file) || typeof bytes !== 'number' ||
      !Number.isSafeInteger(bytes) || bytes <= 0 || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(sha256) ||
      typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt))) return null;
  return value as ArchiveManifest;
}
