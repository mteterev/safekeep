import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { namedArchivePath, s3ObjectName } from './download-name.ts';

const createdAt = new Date('2026-12-03T17:12:43.000Z');
const jobId = 'd9628dac-0f22-47d3-8b5b-0ee20d6c4b71';
const runId = 'c42be6f7-129f-4cbb-bcfe-b57c648e2477';

describe('имя объекта в S3', () => {
  it('кладёт задание и местное время в имя нового файла', () => {
    const path = namedArchivePath('Pilot PostgreSQL 16', jobId, runId, createdAt, 'Europe/Moscow', true);
    assert.equal(s3ObjectName(path, 'backup.dump'), 'Pilot-PostgreSQL-16-2026-12-03T20-12-43+0300.dump');
    assert.equal(s3ObjectName(path, 'manifest.json'), 'Pilot-PostgreSQL-16-2026-12-03T20-12-43+0300.manifest.json');
  });

  it('оставляет backup.dump у архива без нового имени', () => {
    const path = namedArchivePath('Pilot', jobId, runId, createdAt, 'Europe/Moscow', false);
    assert.equal(s3ObjectName(path, 'backup.dump'), 'backup.dump');
    assert.equal(path.split('/').length, 2);
  });

  it('подставляет backup, если в имени задания не осталось букв', () => {
    const path = namedArchivePath('***', jobId, runId, createdAt, 'UTC', true);
    assert.match(s3ObjectName(path, 'backup.sql.gz'), /^backup-2026-12-03T17-12-43\+0000\.sql\.gz$/);
  });
});
