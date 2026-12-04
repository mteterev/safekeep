import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ApiError } from '../../../common/http.ts';
import { Prisma, type Execution } from '#prisma-client';
import { PrismaService } from '../../../database/prisma.service.ts';
import { cloudExists, localExists } from './archive-presence.ts';
import { policyOf, type RetentionPolicy } from './retention-policy.ts';

const day = 86_400_000;
const localReady = Prisma.sql`${localExists} AND (j.node_id IS NOT NULL OR a.local_only = true OR a.had_upload = true OR EXISTS (
  SELECT 1 FROM cloud_catalog c WHERE c.run_id = a.run_id AND c.uploaded_at IS NOT NULL))`;
const noUploadInProgress = Prisma.sql`NOT EXISTS (SELECT 1 FROM execution e WHERE e.run_id = a.run_id
  AND e.kind IN ('upload', 'copy_panel') AND e.state IN ('pending','sending','running'))`;
const otherCopyRecorded = Prisma.sql`((a.panel_copied_at IS NOT NULL AND a.panel_deleted_at IS NULL) OR EXISTS (
  SELECT 1 FROM cloud_catalog c WHERE c.run_id = a.run_id AND c.uploaded_at IS NOT NULL AND c.expired_at IS NULL AND c.retention_error IS NULL))`;
const noReplica = 'Не удалось удалить бэкап с ноды: больше нет доступных копий на панели или в S3';
const panelDue = (now: number) => Prisma.sql`a.panel_copied_at IS NOT NULL AND a.panel_deleted_at IS NULL
  AND (j.deletion_mode = 'immediate' OR (a.panel_days > 0 AND a.panel_copied_at + a.panel_days * ${day} <= ${now}))`;
const localDue = (now: number) => Prisma.sql`${noUploadInProgress} AND (
  (j.deletion_mode = 'immediate' AND ${localExists}) OR (${localReady} AND a.local_days > 0 AND a.created_at + a.local_days * ${day} <= ${now}))`;
const cloudDue = (now: number) => Prisma.sql`${cloudExists}
  AND NOT EXISTS (SELECT 1 FROM execution u WHERE u.run_id = c.run_id AND u.storage_id = c.storage_id AND u.kind = 'upload'
    AND u.state IN ('pending','sending','running'))
  AND (j.deletion_mode = 'immediate' OR s.deletion_mode = 'immediate' OR (c.days > 0 AND c.uploaded_at + c.days * ${day} <= ${now})
    OR (c.uploaded_at IS NULL AND (j.deletion_mode IS NOT NULL OR s.deletion_mode IS NOT NULL)))`;

export async function requireStorageTargets(tx: Prisma.TransactionClient, targets: RetentionPolicy['targets']) {
  if (!targets.length) return;
  const count = await tx.storage.count({ where: { id: { in: targets.map(({ id }) => id) }, deletionMode: null } });
  if (count !== targets.length) throw new ApiError(409, 'Одно из S3-хранилищ удалено или ожидает очистки');
}

@Injectable()
export class RetentionRepository {
  constructor(private readonly db: PrismaService) {}

  async preview(jobId: string, settings: RetentionPolicy) {
    const now = Date.now();
    const local = settings.localDays === 0 ? 0 : Number((await this.db.$queryRaw<{ copies: bigint }[]>`
      SELECT count(*) AS copies FROM archive_catalog a JOIN backup_runs r ON r.id = a.run_id JOIN backup_jobs j ON j.id = r.job_id
      WHERE r.job_id = ${jobId} AND ${localReady} AND a.created_at <= ${now - settings.localDays * day}
        AND (j.node_id IS NULL OR ${otherCopyRecorded})
        AND (a.local_days = 0 OR a.created_at + a.local_days * ${day} > ${now})`)[0].copies);

    const panelDays = settings.panelDays ?? 0;
    const panel = panelDays === 0 ? 0 : Number((await this.db.$queryRaw<{ copies: bigint }[]>`
      SELECT count(*) AS copies FROM archive_catalog a JOIN backup_runs r ON r.id = a.run_id WHERE r.job_id = ${jobId}
        AND a.panel_deleted_at IS NULL AND a.panel_copied_at <= ${now - panelDays * day}
        AND (a.panel_days = 0 OR a.panel_copied_at + a.panel_days * ${day} > ${now})`)[0].copies);
    const targets = await Promise.all(settings.targets.map(async ({ id, days }) => {
      if (days === 0) return { id, copies: 0 };
      const [total] = await this.db.$queryRaw<{ copies: bigint }[]>`
        SELECT count(*) AS copies FROM cloud_catalog c JOIN backup_runs r ON r.id = c.run_id
        WHERE r.job_id = ${jobId} AND c.storage_id = ${id} AND c.expired_at IS NULL AND c.uploaded_at <= ${now - days * day}
          AND (c.days = 0 OR c.uploaded_at + c.days * ${day} > ${now})`;
      return { id, copies: Number(total.copies) };
    }));
    return { local, panel, targets };
  }

  save(jobId: string, policy: RetentionPolicy, revision: number) {
    return this.db.$transaction(async (tx) => {
      const job = await tx.backupJob.findUnique({ where: { id: jobId, deletionMode: null }, select: { nodeId: true } });
      if (!job) {
        throw new ApiError(409, 'Задание удалено или ожидает очистки');
      }
      if (job.nodeId === null && policy.panelDays !== undefined) throw new ApiError(400, 'Панель доступна как назначение для задания ноды');
      await requireStorageTargets(tx, policy.targets);
      const current = await tx.jobStorage.findUnique({ where: { jobId } });
      if ((current?.revision ?? 0) !== revision) throw new ApiError(409, 'Повторите предварительную проверку');
      const saved = await tx.jobStorage.upsert({ where: { jobId }, create: { jobId, revision: revision + 1, policy },
        update: { revision: revision + 1, policy } });
      await tx.archiveCatalog.updateMany({ where: { run: { jobId } }, data: { localDays: policy.localDays } });
      if (policy.panelDays !== undefined) await tx.archiveCatalog.updateMany({ where: { run: { jobId }, panelDays: { not: null } },
        data: { panelDays: policy.panelDays } });
      for (const target of policy.targets) {
        await tx.cloudCatalog.updateMany({ where: { storageId: target.id, archive: { run: { jobId } } }, data: { days: target.days } });
      }
      return policyOf(saved);
    });
  }

  retry(runId: string, nodeId: string | null, requestId: string, storageId: string | null, panel = false) {
    return this.db.$transaction(async (tx) => {
      if (!await tx.backupRun.findUnique({ where: { id: runId, job: { deletionMode: null } }, select: { id: true } })) {
        throw new ApiError(409, 'Задание удалено или ожидает очистки');
      }
      const key = { runId, requestId };
      if (await tx.uploadRetry.findUnique({ where: { runId_requestId: key } })) return { accepted: true };
      const local = await tx.archiveCatalog.findUnique({ where: { runId } });
      const deleting = await tx.execution.findFirst({ where: { runId, kind: 'delete_local', state: { in: ['sending', 'running'] } } });
      if (!local?.createdAt || local.localDeleted || deleting) throw new ApiError(409, 'Локальный архив недоступен');
      const failed = panel ? [] : await tx.$queryRaw<{ storageId: string }[]>`
        SELECT c.storage_id AS storageId FROM cloud_catalog c JOIN s3_storages s ON s.id = c.storage_id
        WHERE c.run_id = ${runId} AND c.uploaded_at IS NULL AND s.deletion_mode IS NULL
        AND (${storageId} IS NULL OR c.storage_id = ${storageId})
        AND (SELECT state FROM execution e WHERE e.run_id = c.run_id AND e.storage_id = c.storage_id AND e.kind = 'upload'
          ORDER BY e.seq DESC LIMIT 1) IN ('failed','interrupted')`;
      if (panel) {
        const latest = await tx.execution.findFirst({ where: { runId, kind: 'copy_panel' }, orderBy: { seq: 'desc' } });
        if (local.panelDays === null || local.panelCopiedAt || !latest || !['failed','interrupted'].includes(latest.state)) {
          throw new ApiError(409, 'Нет неудачного копирования на панель для повтора');
        }
      } else if (!failed.length) throw new ApiError(409, 'Нет неудачных выгрузок для повтора');
      await tx.execution.updateMany({ where: { runId, kind: 'delete_local', state: 'pending' }, data: { state: 'cancelled' } });
      await tx.uploadRetry.create({ data: key });
      if (panel) await tx.execution.create({ data: { id: randomUUID(), runId, kind: 'copy_panel' } });
      else await tx.execution.createMany({ data: failed.map(({ storageId }) => ({ id: randomUUID(), runId, nodeId, storageId, kind: 'upload', createdAt: new Date() })) });
      return { accepted: true };
    });
  }

  async canDelete(tx: Prisma.TransactionClient, command: Execution) {
    const now = Date.now();
    if (command.kind === 'delete_panel') return (await tx.$queryRaw<object[]>`
      SELECT 1 FROM archive_catalog a JOIN backup_runs r ON r.id = a.run_id JOIN backup_jobs j ON j.id = r.job_id
      WHERE a.run_id = ${command.runId} AND ${panelDue(now)}`).length > 0;
    if (command.kind === 'delete_local') return (await tx.$queryRaw<object[]>`
      SELECT 1 FROM archive_catalog a JOIN backup_runs r ON r.id = a.run_id JOIN backup_jobs j ON j.id = r.job_id
      WHERE a.run_id = ${command.runId} AND ${localDue(now)}`).length > 0;
    return (await tx.$queryRaw<object[]>`
      SELECT 1 FROM cloud_catalog c JOIN backup_runs r ON r.id = c.run_id JOIN backup_jobs j ON j.id = r.job_id
      JOIN s3_storages s ON s.id = c.storage_id WHERE c.run_id = ${command.runId} AND c.storage_id = ${command.storageId}
        AND ${cloudDue(now)}`).length > 0;
  }

  enqueueExpired() {
    const now = Date.now();
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`
        UPDATE archive_catalog SET local_error = ${noReplica}
        WHERE local_error IS NOT ${noReplica} AND run_id IN (
          SELECT a.run_id FROM archive_catalog a JOIN backup_runs r ON r.id = a.run_id JOIN backup_jobs j ON j.id = r.job_id
          WHERE j.node_id IS NOT NULL AND j.deletion_mode IS NOT 'immediate' AND ${localDue(now)} AND NOT ${otherCopyRecorded}
            AND NOT EXISTS (SELECT 1 FROM execution e WHERE e.run_id = a.run_id AND e.kind = 'delete_local'
              AND e.state IN ('sending','running')))`;
      const local = await tx.$queryRaw<{ runId: string; nodeId: string | null }[]>`
        SELECT a.run_id AS runId, j.node_id AS nodeId FROM archive_catalog a
        JOIN backup_runs r ON r.id = a.run_id JOIN backup_jobs j ON j.id = r.job_id
        WHERE ${localDue(now)}
        AND (j.node_id IS NULL OR j.deletion_mode = 'immediate' OR ${otherCopyRecorded})
        AND NOT EXISTS (SELECT 1 FROM execution e WHERE e.run_id = a.run_id AND e.kind = 'delete_local'
          AND (e.state IN ('pending','sending','running') OR e.finished_at > ${now - 60_000})) LIMIT 50`;
      const cloud = await tx.$queryRaw<{ runId: string; nodeId: string | null; storageId: string }[]>`
        SELECT c.run_id AS runId, j.node_id AS nodeId, c.storage_id AS storageId FROM cloud_catalog c
        JOIN backup_runs r ON r.id = c.run_id JOIN backup_jobs j ON j.id = r.job_id
        JOIN s3_storages s ON s.id = c.storage_id WHERE ${cloudDue(now)}
        AND NOT EXISTS (SELECT 1 FROM execution e WHERE e.run_id = c.run_id AND e.storage_id = c.storage_id AND e.kind = 'delete_cloud'
          AND (e.state IN ('pending','sending','running') OR e.finished_at > ${now - 60_000})) LIMIT 50`;
      const createdAt = new Date(now);
      const panel = await tx.$queryRaw<{ runId: string }[]>`
        SELECT a.run_id AS runId FROM archive_catalog a JOIN backup_runs r ON r.id = a.run_id JOIN backup_jobs j ON j.id = r.job_id
        WHERE ${panelDue(now)} AND NOT EXISTS (SELECT 1 FROM execution e WHERE e.run_id = a.run_id AND e.kind = 'delete_panel'
          AND (e.state IN ('pending','sending','running') OR e.finished_at > ${now - 60_000})) LIMIT 50`;
      const commands: Prisma.ExecutionCreateManyInput[] = [
        ...local.map((item) => ({ ...item, id: randomUUID(), kind: 'delete_local' as const, createdAt })),
        ...cloud.map((item) => ({ ...item, id: randomUUID(), kind: 'delete_cloud' as const, createdAt })),
        ...panel.map((item) => ({ ...item, id: randomUUID(), kind: 'delete_panel' as const, createdAt })),
      ];
      if (commands.length) await tx.execution.createMany({ data: commands });
    });
  }
}
