import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { commandProtocolVersion, isCommandFrame, isCommandRequest } from '@safekeep/engine/command-protocol.js';
import { OperationRunner, ReceiptStore } from '@safekeep/engine/operations.js';
import { applyStoredArchive, archiveMatches } from '@safekeep/engine/stored-archive.js';

test('WebSocket only accepts correctly shaped requests and replies', () => {
  const id = randomUUID();
  assert.ok(isCommandRequest({ id, method: 'status', args: { id } }));
  assert.equal(isCommandRequest({ id, method: 'status', args: [] }), false);
  assert.ok(isCommandFrame({ type: 'hello', protocol: commandProtocolVersion, nodeId: id }));
  assert.equal(isCommandFrame({ type: 'hello', protocol: commandProtocolVersion + 1, nodeId: id }), false);
  assert.ok(isCommandFrame({ type: 'reply', id, result: null }));
  assert.ok(isCommandFrame({ type: 'reply', id, status: 400, error: 'invalid_method' }));
  assert.equal(isCommandFrame({ type: 'reply', id, status: '400', error: 'invalid_method' }), false);
  assert.equal(isCommandFrame({ type: 'operation', receipt: { id } }), false);
});

for (const published of [true, false]) {
  test(published ? 'restart recovers a published archive without rerunning the dump'
    : 'restart removes unfinished staging and marks the dump interrupted', async (t) => {
    const directory = mkdtempSync(join(tmpdir(), 'safekeep-receipt-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const store = new ReceiptStore(directory);
    const id = randomUUID();
    const runId = randomUUID();
    store.save({ id, runId, kind: 'dump', state: 'running', startedAt: Date.now() });
    const archive = published ? { file: 'backup.dump' } : null;
    const cleaned = [];
    const runner = new OperationRunner(store, {
      publishes: (kind) => kind === 'dump',
      readManifest: async (id) => { assert.equal(id, runId); return archive; },
      cleanStaging: async (id) => { cleaned.push(id); },
    }, 'interrupted', (code) => new Error(code));

    const receipt = await runner.start(id, runId, 'dump', () => assert.fail('dump ran twice'), String);
    assert.equal(receipt.state, published ? 'succeeded' : 'interrupted');
    assert.deepEqual(receipt.result, archive ?? undefined);
    assert.deepEqual(cleaned, published ? [] : [runId]);
    assert.deepEqual(await runner.status(id), receipt);
  });
}

test('stored archive checks the local manifest before upload and keeps delete separate from expiry', async () => {
  const archive = { file: 'backup.dump', bytes: 3, sha256: 'a'.repeat(64) };
  assert.equal(archiveMatches(archive, archive), true);
  assert.equal(archiveMatches(null, archive), false);
  const calls = [];
  const input = {
    archive,
    readManifest: async () => archive,
    directory: '/archives/run',
    deleteLocal: async (file) => { calls.push(['delete', file]); },
    upload: async (directory, file) => { calls.push(['upload', directory, file.file]); },
    expire: async (file) => { calls.push(['expire', file.file]); },
    missing: () => { throw new Error('local_archive_missing'); },
  };
  await assert.rejects(() => applyStoredArchive({ ...input, action: 'upload', readManifest: async () => null }), /local_archive_missing/);
  assert.deepEqual(await applyStoredArchive({ ...input, action: 'upload' }), { uploaded: true });
  assert.deepEqual(await applyStoredArchive({ ...input, action: 'delete_local' }), { deleted: true });
  assert.deepEqual(await applyStoredArchive({ ...input, action: 'expire' }), { deleted: true });
  assert.deepEqual(calls, [
    ['upload', '/archives/run', 'backup.dump'],
    ['delete', 'backup.dump'],
    ['expire', 'backup.dump'],
  ]);
});
