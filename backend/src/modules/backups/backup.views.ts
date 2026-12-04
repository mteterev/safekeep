import { downloadFilename, s3ObjectName } from '@safekeep/engine/download-name.js';
import { policyOf } from '../archives/retention/retention-policy.ts';
import { decryptSecret } from '../../common/secrets.ts';
import type { JobWithStorage, RunWithArchive } from './backups.repository.ts';

export function jobView(job: JobWithStorage) {
  const { password: _password, apiKey: _apiKey, command: _command, profile, ...stored } = JSON.parse(decryptSecret(job.source, job.id));
  const source = profile ? { ...stored, profile: { endpoint: profile.endpoint, bucket: profile.bucket, prefix: profile.prefix } } : stored;
  return { id: job.id, name: job.name, s3Name: job.s3Name, nodeId: job.nodeId, nodeName: job.node?.name ?? null, source, cron: job.cron, timezone: job.timezone,
    enabled: job.enabled, nextAt: job.nextAt?.getTime() ?? null, storage: policyOf(job.storage), deletionMode: job.deletionMode };
}

function attemptsOf(operations: RunWithArchive['operations']) {
  return operations.map((attempt, index) => ({ number: index + 1, startedAt: (attempt.startedAt ?? attempt.createdAt).getTime(),
    finishedAt: attempt.finishedAt?.getTime() ?? null, error: attempt.error }));
}

function presentedArchive(run: RunWithArchive, job: { name: string; timezone: string }) {
  const manifest = run.manifest;
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) return null;
  const file = 'file' in manifest && typeof manifest.file === 'string' ? manifest.file : '';
  if (!file) return manifest;
  const saved = (stored: string) => {
    const object = s3ObjectName(run.s3Path, stored);
    return object === stored ? downloadFilename(job.name, run.createdAt, job.timezone, stored) : object;
  };
  return { ...manifest, downloadName: saved(file), manifestName: saved('manifest.json') };
}

function objectKey(run: RunWithArchive, storageId: string, profile: string, file: string) {
  let prefix = '';
  try {
    const stored = JSON.parse(decryptSecret(profile, storageId)) as { prefix?: unknown };
    if (typeof stored.prefix === 'string') prefix = stored.prefix.replace(/^\/+|\/+$/g, '');
  } catch { prefix = ''; }
  const folder = run.s3Path?.split('/').slice(0, 2).join('/') || `${run.jobId}/${run.id}/${storageId}`;
  return [prefix, 'safekeep', folder, s3ObjectName(run.s3Path, file)].filter(Boolean).join('/');
}

export function runView(run: RunWithArchive, job: { name: string; timezone: string }) {
  const local = run.archive;
  const archive = presentedArchive(run, job);
  const storedFile = archive && typeof archive === 'object' && 'file' in archive && typeof archive.file === 'string' ? archive.file : '';
  const transfers = run.operations.filter((operation) => operation.kind === 'copy_panel');
  const transfer = transfers.at(-1);
  const panel = local && local.panelDays !== null ? {
    days: local.panelDays, available: !!local.panelCopiedAt && !local.panelDeletedAt,
    status: local.panelDeletedAt ? 'expired' : local.panelCopiedAt ? 'uploaded' : transfer?.state === 'sending' || transfer?.state === 'running' ? 'uploading' :
      transfer?.state === 'failed' || transfer?.state === 'interrupted' ? 'failed' : transfer?.state === 'cancelled' ? 'cancelled' : 'pending',
    error: local.panelError, attempt: transfer?.seq ?? 0, attempts: attemptsOf(transfers),
  } : null;
  const copies = local?.copies.map((copy) => {
    const history = run.operations.filter((operation) => operation.storageId === copy.storageId);
    const previous = history.at(-1);
    let status = 'pending';
    if (copy.expiredAt) status = 'expired';
    else if (copy.uploadedAt) status = 'uploaded';
    else if (previous?.state === 'failed' || previous?.state === 'interrupted') status = 'failed';
    else if (previous?.state === 'running' || previous?.state === 'sending') status = 'uploading';
    else if (previous?.state === 'cancelled') status = 'cancelled';
    return { id: copy.storageId, name: copy.storage.name, status, canRetry: status === 'failed' && !copy.storage.deletionMode,
      days: copy.days, uploadedAt: copy.uploadedAt?.getTime() ?? null, key: storedFile ? objectKey(run, copy.storageId, copy.storage.profile, storedFile) : null,
      error: previous?.error ?? null, retentionError: copy.retentionError, attempts: attemptsOf(history) };
  });
  const result = archive ? { archive, local: local ? {
    available: local.localDeleted === null, status: local.localDeleted ? 'expired' : 'uploaded', days: local.localDays, error: local.localError,
  } : undefined, panel, copies } : null;
  return { id: run.id, trigger: run.trigger, scheduledAt: run.scheduledAt?.getTime() ?? null, createdAt: run.createdAt.getTime(), status: run.status, error: run.error, result };
}
