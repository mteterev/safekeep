import { HttpException, Injectable } from '@nestjs/common';
import { apiError, identifier, publicError, type RecordValue } from '../../common/protocol.ts';
import { applyStoredArchive } from '@safekeep/engine/stored-archive.js';
import { parseArchive } from '../archives/archive-format.ts';
import { LocalArchives } from '../archives/local-archives.service.ts';
import { DatabaseBackups } from '../backups/database-backups.service.ts';
import { parseProfile } from '../storage/s3-profile.ts';
import { S3StorageService, s3Error } from '../storage/s3-storage.service.ts';
import type { Kind, Receipt } from './command.types.ts';
import { OperationRunner } from '@safekeep/engine/operations.js';
import { ReceiptStore } from './receipt.store.ts';

@Injectable()
export class OperationsService {
  private readonly runner: OperationRunner<Kind>;

  constructor(receipts: ReceiptStore, private readonly archives: LocalArchives,
    private readonly backups: DatabaseBackups, private readonly storage: S3StorageService) {
    this.runner = new OperationRunner(receipts, { publishes: (kind) => kind === 'dump',
      readManifest: (id) => archives.readManifest(id), cleanStaging: (id) => archives.cleanStaging(id) },
    'Нода перезапустилась во время операции', (code) => apiError(409, code));
  }

  checkSource(source: unknown) { return this.backups.check(source); }

  status(id: string) { return this.runner.status(id); }

  private async run(kind: Kind, runId: string, args: RecordValue) {
    if (kind === 'dump') return this.backups.create(runId, args.source);
    const archive = parseArchive(args.archive);
    const stored = () => {
      const jobId = identifier(args.jobId);
      const target = { id: identifier(args.storageId), profile: parseProfile(args.profile), s3Path: args.s3Path };
      return { jobId, target };
    };
    return applyStoredArchive({
      action: kind === 'upload' ? 'upload' : kind === 'delete_local' ? 'delete_local' : 'expire',
      archive,
      readManifest: () => this.archives.readManifest(runId),
      directory: this.archives.directory(runId),
      deleteLocal: (file) => this.archives.delete(runId, file),
      upload: async (directory, file) => {
        const { jobId, target } = stored();
        await this.storage.uploadArchive(target, jobId, runId, directory, file);
      },
      expire: async (file) => {
        const { jobId, target } = stored();
        await this.storage.expireArchive(target, jobId, runId, file);
      },
      missing: () => { throw apiError(409, 'local_archive_missing'); },
    });
  }

  start(args: RecordValue, publish: (receipt: Receipt) => void) {
    const id = identifier(args.id);
    const runId = identifier(args.runId);
    const kind = args.kind as Kind;
    if (!['dump', 'upload', 'delete_local', 'delete_cloud'].includes(kind) || (kind === 'dump' && id !== runId)) throw apiError(400, 'invalid_kind');
    return this.runner.start(id, runId, kind, () => () => this.run(kind, runId, args),
      (error) => error instanceof HttpException ? publicError(error).error :
        kind === 'dump' || kind === 'delete_local' ? (error instanceof Error ? error.message.slice(0, 4096) : 'Ошибка операции') : s3Error(error),
      publish);
  }
}
