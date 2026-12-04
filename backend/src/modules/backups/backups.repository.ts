import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ApiError } from '../../common/http.ts';
import { decryptSecret } from '../../common/secrets.ts';
import type { Prisma, Trigger } from '#prisma-client';
import { PrismaService } from '../../database/prisma.service.ts';
import { namedArchivePath } from '@safekeep/engine/download-name.js';
import { policyOf } from '../archives/retention/retention-policy.ts';
import { requireStorageTargets } from '../archives/retention/retention.repository.ts';

const withStorage = { storage: true, node: { select: { name: true, lastInfo: true } } } as const;
const withArchive = {
  archive: { include: { copies: { include: { storage: { select: { name: true, deletionMode: true, profile: true } } }, orderBy: { storage: { name: 'asc' } } } } },
  operations: { where: { kind: { in: ['upload', 'copy_panel'] } }, orderBy: { seq: 'asc' } },
} as const satisfies Prisma.BackupRunInclude;

export type JobWithStorage = Prisma.BackupJobGetPayload<{ include: typeof withStorage }>;
export type RunWithArchive = Prisma.BackupRunGetPayload<{ include: typeof withArchive }>;

@Injectable()
export class BackupsRepository {
  constructor(private readonly db: PrismaService) {}

  list() { return this.db.backupJob.findMany({ include: withStorage, orderBy: [{ name: 'asc' }, { id: 'asc' }] }); }

  listNames(offset: number, limit: number) {
    return this.db.backupJob.findMany({ where: { deletionMode: null }, select: { id: true, name: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: offset, take: limit });
  }

  find(id: string) { return this.db.backupJob.findUnique({ where: { id }, include: withStorage }); }
  create(data: Prisma.BackupJobUncheckedCreateInput, targets: Parameters<typeof requireStorageTargets>[1]) {
    return this.db.$transaction(async (tx) => {
      if (data.nodeId && !await tx.node.findUnique({ where: { id: data.nodeId }, select: { id: true } })) throw new ApiError(409, 'Нода удалена');
      await requireStorageTargets(tx, targets);
      return tx.backupJob.create({ data, include: withStorage });
    });
  }

  updateSchedule(id: string, data: Pick<Prisma.BackupJobUpdateInput, 'cron' | 'timezone' | 'enabled' | 'nextAt'>) {
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.backupJob.updateMany({ where: { id, deletionMode: null }, data });
      if (!count) throw new ApiError(409, 'Задание удалено или ожидает очистки');
      return tx.backupJob.findUniqueOrThrow({ where: { id }, include: withStorage });
    });
  }

  async rename(id: string, name: string) {
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.backupJob.updateMany({ where: { id, deletionMode: null }, data: { name } });
      if (!count) throw new ApiError(409, 'Задание удалено или ожидает очистки');
      return tx.backupJob.findUniqueOrThrow({ where: { id }, include: withStorage });
    });
  }

  due(now: Date, limit?: number) {
    return this.db.backupJob.findMany({ where: { deletionMode: null, enabled: true, nextAt: { lte: now } }, orderBy: [{ nextAt: 'asc' }, { id: 'asc' }], take: limit });
  }

  compareSchedule(jobId: string, wasDue: Date, nextAt: Date) {
    return this.db.backupJob.updateMany({ where: { id: jobId, enabled: true, nextAt: wasDue }, data: { nextAt } });
  }

  acceptSlot(jobId: string, scheduledAt: Date, nextAt: Date) {
    return this.db.$transaction(async (tx) => {
      const updated = await tx.backupJob.updateMany({ where: { id: jobId, enabled: true, nextAt: scheduledAt }, data: { nextAt } });
      if (!updated.count) return;
      const job = await tx.backupJob.findUniqueOrThrow({ where: { id: jobId }, include: withStorage });
      await this.enqueue(tx, job, `schedule:${scheduledAt.getTime()}`, 'schedule', scheduledAt);
    });
  }

  manual(jobId: string, requestId: string) {
    return this.db.$transaction(async (tx) => {
      const job = await tx.backupJob.findUnique({ where: { id: jobId, deletionMode: null }, include: withStorage });
      if (!job) throw new ApiError(409, 'Задание удалено или ожидает очистки');
      return this.enqueue(tx, job, `manual:${requestId}`, 'manual', null);
    });
  }

  private async enqueue(tx: Prisma.TransactionClient, job: JobWithStorage, slotKey: string, trigger: Trigger, scheduledAt: Date | null) {
    const existing = await tx.backupRun.findUnique({ where: { jobId_slotKey: { jobId: job.id, slotKey } }, include: withArchive });
    if (existing) return existing;
    const id = randomUUID();
    const policy = policyOf(job.storage);
    const createdAt = new Date();
    const nodeInfo = job.node?.lastInfo as { features?: string[] } | null | undefined;
    const namedPaths = job.nodeId === null || nodeInfo?.features?.includes('s3:named-paths');
    const namedFiles = job.nodeId === null || nodeInfo?.features?.includes('s3:named-files');
    let s3Path: string | null = null;
    if (namedPaths && policy.targets.length) {
      const profiles = await tx.storage.findMany({ where: { id: { in: policy.targets.map((target) => target.id) } } });
      const namespaces = new Set(profiles.map(({ id, profile }) => {
        const { endpoint, bucket, prefix } = JSON.parse(decryptSecret(profile, id));
        return JSON.stringify([endpoint, bucket, prefix]);
      }));
      if (profiles.length === namespaces.size) {
        s3Path = namedArchivePath(job.s3Name, job.id, id, createdAt, job.timezone, !!namedFiles);
      }
    }
    return tx.backupRun.create({
      data: {
        id, jobId: job.id, slotKey, trigger, scheduledAt, createdAt, s3Path,
        archive: { create: { localDays: policy.localDays, panelDays: policy.panelDays, localOnly: policy.targets.length === 0 && policy.panelDays === undefined,
          copies: { create: policy.targets.map((target) => ({ storageId: target.id, days: target.days })) } } },
        operations: { create: { id, nodeId: job.nodeId, kind: 'dump', createdAt: new Date() } },
      },
      include: withArchive,
    });
  }

  history(jobId: string) { return this.db.backupRun.findMany({ where: { jobId }, orderBy: { seq: 'desc' }, take: 30, include: withArchive }); }

  run(id: string) { return this.db.backupRun.findUnique({ where: { id },
    include: { ...withArchive, job: { select: { deletionMode: true, name: true, timezone: true } } } }); }

  overview() {
    const now = Date.now();
    return this.db.$queryRaw<{ id: string; lastBackup: bigint | null; delayed: bigint; latestStatus: string | null; failedCopies: bigint }[]>`
      SELECT j.id,
        (SELECT max(a.created_at) FROM archive_catalog a JOIN backup_runs r ON r.id = a.run_id
          WHERE r.job_id = j.id AND r.status = 'succeeded' AND
          (a.local_only = true OR a.panel_copied_at IS NOT NULL OR a.had_upload = true OR EXISTS
            (SELECT 1 FROM cloud_catalog c WHERE c.run_id = r.id AND c.uploaded_at IS NOT NULL))) AS lastBackup,
        (SELECT count(*) FROM execution e JOIN backup_runs r ON r.id = e.run_id
          WHERE r.job_id = j.id AND ((e.state IN ('pending', 'sending') AND e.created_at < ${now - 15 * 60_000})
          OR (e.state = 'running' AND coalesce(e.started_at, e.created_at) < ${now - 6 * 60 * 60_000}))) AS delayed,
        (SELECT r.status FROM backup_runs r WHERE r.job_id = j.id ORDER BY r.seq DESC LIMIT 1) AS latestStatus,
        (SELECT count(*) FROM cloud_catalog c
          WHERE c.run_id = (SELECT r.id FROM backup_runs r WHERE r.job_id = j.id ORDER BY r.seq DESC LIMIT 1)
            AND c.uploaded_at IS NULL AND c.expired_at IS NULL AND
            (SELECT u.state FROM execution u WHERE u.run_id = c.run_id AND u.storage_id = c.storage_id
              AND u.kind = 'upload' ORDER BY u.seq DESC LIMIT 1) IN ('failed', 'interrupted')) AS failedCopies
      FROM backup_jobs j`;
  }
}
