import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.ts';

@Injectable()
export class ArchivesRepository {
  constructor(private readonly db: PrismaService) {}

  job(jobId: string) { return this.db.backupJob.findUnique({ where: { id: jobId }, select: { storage: true, source: true } }); }

  run(jobId: string, runId: string) {
    return this.db.backupRun.findUnique({ where: { jobId, id: runId }, select: { id: true, createdAt: true, manifest: true, s3Path: true,
      archive: { select: { createdAt: true, localDeleted: true, panelCopiedAt: true, panelDeletedAt: true } },
      job: { select: { nodeId: true, name: true, timezone: true } } } });
  }

  async copyAvailable(runId: string, storageId: string) {
    return !!await this.db.cloudCatalog.findUnique({ where: { runId_storageId: { runId, storageId }, uploadedAt: { not: null }, expiredAt: null }, select: { runId: true } });
  }

}
