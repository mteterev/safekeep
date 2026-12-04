import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseRetention } from './retention-policy.ts';

const first = '11111111-1111-4111-8111-111111111111';
const second = '22222222-2222-4222-8222-222222222222';

describe('хранение', () => {
  it('превращает пустой срок на ноде в ноль и сортирует назначения', () => {
    const policy = parseRetention({ localDays: null, panelDays: 7, targets: [{ id: second, days: 30 }, { id: first, days: null }] });
    assert.deepEqual(policy, { localDays: 0, panelDays: 7, targets: [{ id: first, days: 0 }, { id: second, days: 30 }] });
  });

  it('отклоняет повтор, пустой срок панели и слишком большой срок', () => {
    assert.throws(() => parseRetention({ localDays: 1, targets: [{ id: first, days: 1 }, { id: first, days: 2 }] }), /назначений S3/);
    assert.throws(() => parseRetention({ localDays: 1, panelDays: null, targets: [] }), /копии на панели/);
    assert.throws(() => parseRetention({ localDays: 36501, targets: [] }), /сроки хранения/);
  });
});
