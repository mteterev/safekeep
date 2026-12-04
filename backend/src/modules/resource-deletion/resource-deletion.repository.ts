import { Injectable } from '@nestjs/common';
import { ApiError } from '../../common/http.ts';
import type { DeletionMode } from '#prisma-client';
import { PrismaService } from '../../database/prisma.service.ts';
import { cloudExists, localExists } from '../archives/retention/archive-presence.ts';
import { policyOf } from '../archives/retention/retention-policy.ts';

const openStates = ['pending', 'sending', 'running'] as const;

export function deletionMode(value: unknown): DeletionMode {
  if (value !== 'immediate' && value !== 'retention') throw new ApiError(400, 'Выберите режим удаления');
  return value;
}

@Injectable()
export class ResourceDeletionRepository {
  constructor(private readonly db: PrismaService) {}

  job(id: string, requested: DeletionMode) {
    return this.db.$transaction(async (tx) => {
      const job = await tx.backupJob.findUnique({ where: { id }, select: { deletionMode: true } });
      if (!job) throw new ApiError(404, 'Задание не найдено');
      const mode = job.deletionMode === 'immediate' ? 'immediate' : requested;
      await tx.backupJob.update({ where: { id }, data: { deletionMode: mode, enabled: false, nextAt: null } });
      await tx.backupRun.updateMany({ where: { jobId: id, operations: { some: { kind: 'dump', state: 'pending' } } },
        data: { status: 'cancelled' } });
      await tx.execution.updateMany({ where: { run: { jobId: id }, state: 'pending', kind: { in: mode === 'immediate' ? ['dump', 'upload', 'copy_panel'] : ['dump'] } },
        data: { state: 'cancelled', finishedAt: new Date() } });
      return { deletionMode: mode };
    });
  }

  storage(id: string, requested: DeletionMode) {
    return this.db.$transaction(async (tx) => {
      const storage = await tx.storage.findUnique({ where: { id }, select: { deletionMode: true } });
      if (!storage) throw new ApiError(404, 'S3-хранилище не найдено');
      const mode = storage.deletionMode === 'immediate' ? 'immediate' : requested;
      await tx.storage.update({ where: { id }, data: { deletionMode: mode } });
      for (const current of await tx.jobStorage.findMany()) {
        const { localDays, panelDays, targets } = policyOf(current);
        const remaining = targets.filter((target) => target.id !== id);
        if (remaining.length !== targets.length) await tx.jobStorage.update({ where: { jobId: current.jobId },
          data: { revision: { increment: 1 }, policy: { localDays, ...(panelDays === undefined ? {} : { panelDays }), targets: remaining } } });
      }
      await tx.execution.updateMany({ where: { storageId: id, kind: 'upload', state: 'pending' }, data: { state: 'cancelled', finishedAt: new Date() } });
      await tx.monitoringLimit.deleteMany({ where: { kind: 'storage', id } });
      await tx.monitoringState.deleteMany({ where: { kind: 'storage', id } });
      return { deletionMode: mode };
    });
  }

  node(id: string) {
    return this.db.$transaction(async (tx) => {
      if (await tx.backupJob.findFirst({ where: { nodeId: id }, select: { id: true } })) {
        throw new ApiError(409, 'Сначала удалите задания этой ноды и дождитесь очистки их копий');
      }
      const limits = await tx.monitoringLimit.findMany({ where: { nodeId: id, kind: 'storage' }, select: { id: true } });
      const storageIds = limits.map((limit) => limit.id);
      await tx.monitoringLimit.updateMany({ where: { kind: 'storage', nodeId: id }, data: { nodeId: null } });
      await tx.monitoringLimit.deleteMany({ where: { kind: 'node', id } });
      await tx.monitoringState.deleteMany({ where: { OR: [{ kind: { in: ['connection', 'node'] }, id }, { kind: 'storage', id: { in: storageIds } }] } });
      await tx.storageUsage.deleteMany({ where: { id: { in: storageIds } } });
      if (!(await tx.node.deleteMany({ where: { id } })).count) throw new ApiError(404, 'Нода не найдена');
      return { removed: true };
    });
  }

  finalize() {
    return this.db.$transaction(async (tx) => {
      const jobs = await tx.$queryRaw<{ id: string }[]>`
        SELECT j.id FROM backup_jobs j WHERE j.deletion_mode IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM execution e JOIN backup_runs r ON r.id = e.run_id WHERE r.job_id = j.id AND e.state IN ('pending','sending','running'))
          AND NOT EXISTS (SELECT 1 FROM archive_catalog a JOIN backup_runs r ON r.id = a.run_id WHERE r.job_id = j.id AND ${localExists})
          AND NOT EXISTS (SELECT 1 FROM archive_catalog a JOIN backup_runs r ON r.id = a.run_id
            WHERE r.job_id = j.id AND a.panel_copied_at IS NOT NULL AND a.panel_deleted_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM cloud_catalog c JOIN backup_runs r ON r.id = c.run_id WHERE r.job_id = j.id AND ${cloudExists}) LIMIT 20`;
      const jobIds = jobs.map((job) => job.id);
      if (jobIds.length) {
        const run = { jobId: { in: jobIds } };
        await tx.execution.deleteMany({ where: { run } });
        await tx.cloudCatalog.deleteMany({ where: { archive: { run } } });
        await tx.uploadRetry.deleteMany({ where: { archive: { run } } });
        await tx.archiveCatalog.deleteMany({ where: { run } });
        await tx.backupRun.deleteMany({ where: run });
        await tx.jobStorage.deleteMany({ where: run });
        await tx.backupJob.deleteMany({ where: { id: { in: jobIds } } });
      }

      const storages = await tx.$queryRaw<{ id: string }[]>`
        SELECT s.id FROM s3_storages s WHERE s.deletion_mode IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM execution e WHERE e.storage_id = s.id AND e.state IN ('pending','sending','running'))
          AND NOT EXISTS (SELECT 1 FROM cloud_catalog c WHERE c.storage_id = s.id AND ${cloudExists}) LIMIT 20`;
      const storageIds = storages.map((storage) => storage.id);
      if (storageIds.length) {
        const where = { storageId: { in: storageIds } };
        await tx.archiveCatalog.updateMany({ where: { copies: { some: { ...where, uploadedAt: { not: null } } } }, data: { hadUpload: true } });
        await tx.execution.deleteMany({ where });
        await tx.cloudCatalog.deleteMany({ where });
        await tx.storage.deleteMany({ where: { id: { in: storageIds } } });
      }
    });
  }
}
