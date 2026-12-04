import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { PrismaClient } from '#prisma-client';
import { RetentionRepository } from '../dist/modules/archives/retention/retention.repository.js';
import { sqliteAdapter } from '../dist/database/sqlite.adapter.js';

test('retention protects the only recorded node copy and retry queues only failed S3 uploads', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'safekeep-retention-'));
  const filename = join(directory, 'panel.sqlite');
  const migrations = new URL('../prisma/migrations/', import.meta.url);
  const schema = new DatabaseSync(filename);
  try {
    for (const entry of readdirSync(migrations, { withFileTypes: true }).filter((entry) => entry.isDirectory()).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))) {
      schema.exec(readFileSync(new URL(entry.name + '/migration.sql', migrations), 'utf8'));
    }
  } finally { schema.close(); }

  const db = new PrismaClient({ adapter: sqliteAdapter(filename) });
  t.after(async () => {
    await db.$disconnect();
    rmSync(directory, { recursive: true, force: true });
  });
  const retention = new RetentionRepository(db);
  const createdAt = new Date(Date.now() - 3 * 86_400_000);
  await db.node.create({ data: { id: 'node', name: 'fixture', host: 'localhost', port: 8788, scheme: 'http', secret: 'fixture' } });
  await db.backupJob.create({ data: { id: 'job', name: 'fixture', nodeId: 'node', source: '{}', cron: '0 0 * * *', timezone: 'UTC', enabled: false } });
  await db.backupRun.create({ data: { id: 'run', jobId: 'job', slotKey: 'fixture', trigger: 'manual' } });
  await db.archiveCatalog.create({ data: { runId: 'run', localDays: 1, createdAt } });
  await db.storage.createMany({ data: ['a', 'b'].map((id) => ({ id, name: id, profile: '{}' })) });
  await db.cloudCatalog.createMany({ data: ['a', 'b'].map((storageId) => ({ runId: 'run', storageId })) });
  await db.execution.createMany({ data: ['a', 'b'].map((storageId) => ({
    id: 'upload-' + storageId, runId: 'run', nodeId: 'node', kind: 'upload', state: 'failed', storageId,
  })) });

  await retention.enqueueExpired();
  assert.equal(await db.execution.count({ where: { kind: 'delete_local' } }), 0);
  assert.ok((await db.archiveCatalog.findUniqueOrThrow({ where: { runId: 'run' } })).localError);

  await db.cloudCatalog.update({ where: { runId_storageId: { runId: 'run', storageId: 'a' } }, data: { uploadedAt: createdAt } });
  await retention.enqueueExpired();
  assert.equal(await db.execution.count({ where: { kind: 'delete_local', state: 'pending' } }), 1);

  await retention.retry('run', 'node', 'retry', null);
  await retention.retry('run', 'node', 'retry', null);
  assert.equal(await db.execution.count({ where: { kind: 'delete_local', state: 'pending' } }), 0);
  assert.deepEqual(await db.execution.findMany({
    where: { kind: 'upload', state: 'pending' }, select: { storageId: true },
  }), [{ storageId: 'b' }]);
});
