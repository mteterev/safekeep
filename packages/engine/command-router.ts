import { isArchiveFile, type Archive } from './archive-format.ts';
import { acceptedDownloadName } from './download-name.ts';
import type { S3Profile } from './s3-profile.ts';
import type { S3StorageService } from './s3-storage.ts';

import { commandMethods, type CommandArgs as Args, type CommandMethod } from './command-protocol.ts';

type Executor = {
  start(args: Args): unknown;
  status(id: string): unknown;
  checkSource(source: unknown): unknown;
  verifyLocal?(args: Args): unknown;
};

type Protocol = {
  id(value: unknown): string;
  archive(value: unknown): Archive;
  profile(value: unknown): S3Profile;
  error(code: 'invalid_method' | 'invalid_archive_file'): Error;
  namedPathsByDefault?: boolean;
};

export async function dispatchCommand(method: CommandMethod, args: Args, executor: Executor, storage: S3StorageService, protocol: Protocol) {
  if (!commandMethods.has(method)) throw protocol.error('invalid_method');
  switch (method) {
    case 'start': return executor.start(protocol.namedPathsByDefault ? args : { ...args, s3Path: undefined });
    case 'startS3Named':
      if (typeof args.s3Path === 'string' && (args.kind === 'upload' || args.kind === 'delete_cloud')) return executor.start(args);
      break;
    case 'status': return executor.status(protocol.id(args.id));
    case 'checkSource': return executor.checkSource(args.source);
    case 'verifyLocal':
      if (executor.verifyLocal) return executor.verifyLocal(args);
      break;
    case 'checkS3': return storage.inspectS3(protocol.profile(args.profile));
    case 'usage': return storage.storageUsage(protocol.profile(args.profile), protocol.id(args.storageId));
    case 'verifyS3':
    case 'verifyS3Named':
    case 'download':
    case 'downloadS3Named': {
      const named = method === 'verifyS3Named' || method === 'downloadS3Named';
      if (named && typeof args.s3Path !== 'string') break;
      const target = { id: protocol.id(args.storageId), profile: protocol.profile(args.profile),
        s3Path: named || protocol.namedPathsByDefault ? args.s3Path : undefined };
      const job = protocol.id(args.jobId);
      const run = protocol.id(args.runId);
      if (method === 'verifyS3' || method === 'verifyS3Named') return storage.verifyArchive(target, job, run, protocol.archive(args.archive));
      if (!isArchiveFile(args.file) && args.file !== 'manifest.json') throw protocol.error('invalid_archive_file');
      return { url: await storage.archiveUrl(target, job, run, args.file, acceptedDownloadName(args.downloadName, args.file)), expiresIn: 900 };
    }
  }
  throw protocol.error('invalid_method');
}
