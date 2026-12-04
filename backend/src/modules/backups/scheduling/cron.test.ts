import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nextSlot, parseSchedule } from './cron.ts';

describe('расписание', () => {
  it('принимает пять полей и считает следующий запуск', () => {
    const schedule = parseSchedule({ cron: '0 0 * * *', timezone: 'UTC', enabled: true });
    assert.deepEqual(schedule, { cron: '0 0 * * *', timezone: 'UTC', enabled: true });
    assert.equal(nextSlot(schedule, 'job', new Date('2026-12-03T17:12:43.000Z')).toISOString(), '2026-12-04T00:00:00.000Z');
  });

  it('отклоняет неполное выражение, неверное поле и чужой пояс', () => {
    assert.throws(() => parseSchedule({ cron: '0 0 * *', timezone: 'UTC', enabled: true }), /пяти полей/);
    assert.throws(() => parseSchedule({ cron: '60 * * * *', timezone: 'UTC', enabled: true }), /неверно/);
    assert.throws(() => parseSchedule({ cron: '0 0 * * *', timezone: 'Mars/Base', enabled: false }), /часовой пояс/);
    assert.throws(() => parseSchedule(null), /расписание/);
  });
});
