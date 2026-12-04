import type { JobStorage } from '#prisma-client';
import { ApiError, isUuid } from '../../../common/api-error.ts';

export type RetentionPolicy = { localDays: number; panelDays?: number; targets: { id: string; days: number }[] };

const validDays = (value: unknown): value is number | null => value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 36500);

export function parseRetention(input: unknown): RetentionPolicy {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ApiError(400, 'Проверьте настройки хранения');
  const { localDays, panelDays, targets } = input as Record<string, unknown>;
  if (!validDays(localDays) || !Array.isArray(targets)) throw new ApiError(400, 'Укажите сроки хранения и назначения S3');
  const ids = new Set<string>();
  const settings: RetentionPolicy = { localDays: localDays ?? 0, targets: [] };
  if (panelDays !== undefined) {
    if (panelDays === null || !validDays(panelDays)) throw new ApiError(400, 'Проверьте срок хранения копии на панели');
    settings.panelDays = panelDays;
  }
  for (const target of targets) {
    const fields = target && typeof target === 'object' ? target as { id?: unknown; days?: unknown } : {};
    if (!isUuid(fields.id) || ids.has(fields.id) || !validDays(fields.days)) throw new ApiError(400, 'Проверьте сроки и список назначений S3');
    ids.add(fields.id);
    settings.targets.push({ id: fields.id, days: fields.days ?? 0 });
  }
  settings.targets.sort((left, right) => left.id.localeCompare(right.id));
  return settings;
}

export function policyOf(storage: Pick<JobStorage, 'policy' | 'revision'> | null) {
  const empty: RetentionPolicy = { localDays: 0, targets: [] };
  return { ...(storage ? storage.policy as RetentionPolicy : empty), revision: storage?.revision ?? 0 };
}
