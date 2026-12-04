import { CronExpressionParser } from 'cron-parser';
import { ApiError } from '../../../common/api-error.ts';

export type Schedule = { cron: string; timezone: string; enabled: boolean };

const zones = new Set(['UTC', ...Intl.supportedValuesOf('timeZone')]);

export function nextSlot(schedule: Schedule, seed: string, now: Date) {
  try { return CronExpressionParser.parse(schedule.cron, { tz: schedule.timezone, hashSeed: seed, currentDate: now }).next().toDate(); }
  catch { throw new ApiError(400, 'По этому расписанию нет следующего запуска'); }
}

export function parseSchedule(value: unknown): Schedule {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'Проверьте расписание');
  const { cron, timezone, enabled } = value as Record<string, unknown>;
  if (typeof enabled !== 'boolean') throw new ApiError(400, 'Укажите состояние расписания');
  return { cron: cronOf(cron), timezone: zoneOf(timezone), enabled };
}

function zoneOf(value: unknown) {
  if (typeof value !== 'string' || !zones.has(value)) throw new ApiError(400, 'Укажите часовой пояс из списка IANA');
  return value;
}

function cronOf(value: unknown) {
  const cron = typeof value === 'string' ? value.trim() : '';
  if (cron.split(/\s+/).length !== 5 || cron.length > 120) {
    throw new ApiError(400, 'Укажите cron из пяти полей: минута, час, день, месяц и день недели');
  }
  try { CronExpressionParser.parse(cron); }
  catch { throw new ApiError(400, 'Выражение cron составлено неверно'); }
  return cron;
}
