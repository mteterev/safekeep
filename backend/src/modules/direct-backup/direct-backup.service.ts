import type { CommandMethod } from '@safekeep/engine/command-protocol.js';
import { Injectable } from '@nestjs/common';
import { OperationRunner, ReceiptStore } from '@safekeep/engine/operations.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApiError, isUuid } from '../../common/http.ts';
import { stateDirectory } from '../../database/location.ts';
import { NodesService } from '../nodes/nodes.service.ts';
import { Readable } from 'node:stream';
import { SshConnections } from '../ssh/ssh.service.ts';
import { throughSsh } from '../ssh/tunnel.ts';
import { dispatchCommand } from '@safekeep/engine/command-router.js';
import { applyStoredArchive, archiveMatches } from '@safekeep/engine/stored-archive.js';
import { parseArchive } from './archive-format.ts';
import { checkMongo } from './mongo-check.ts';
import { dumpDatabase } from '@safekeep/engine/dump-database.js';
import { checkMySql } from '@safekeep/engine/engines/mysql.js';
import { checkPostgres } from '@safekeep/engine/engines/postgres.js';
import { checkChroma } from '@safekeep/engine/engines/chroma.js';
import { checkQdrant } from '@safekeep/engine/engines/qdrant.js';
import { LocalArchives } from './local-archives.ts';
import { parseProfile } from './s3-profile.ts';
import { S3StorageService, s3Error } from './s3-storage.ts';
import { parseDirectSource, type DatabaseSource, type Source } from './source.ts';
import { checkS3Source, dumpS3Source } from '@safekeep/engine/engines/s3.js';

type Args = Record<string, unknown>;
type Kind = 'dump' | 'upload' | 'delete_local' | 'delete_cloud' | 'copy_panel' | 'delete_panel';

function idOf(value: unknown) {
  if (!isUuid(value)) throw new ApiError(400, 'invalid_id');
  return value;
}

function kindOf(value: unknown): Kind {
  if (value !== 'dump' && value !== 'upload' && value !== 'delete_local' && value !== 'delete_cloud' && value !== 'copy_panel' && value !== 'delete_panel') {
    throw new ApiError(400, 'invalid_kind');
  }
  return value;
}

function sourceError(error: unknown, source: Source | null, limit = 4096) {
  if (!(error instanceof Error)) return 'Ошибка резервного копирования';
  const code = (error.cause as NodeJS.ErrnoException | undefined)?.code ?? (error as NodeJS.ErrnoException).code;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'Не удалось найти адрес источника';
  if (code === 'ECONNREFUSED') return 'Источник отклонил соединение. Проверьте адрес, порт и доступ с панели';
  if (code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT' || error.name === 'TimeoutError') return 'Истекло время ожидания ответа от источника';
  const secret = source ? ('password' in source ? source.password : 'apiKey' in source ? source.apiKey : source.profile.secretKey) : '';
  const detail = secret ? error.message.replaceAll(secret, '[скрыто]')
    .replaceAll(encodeURIComponent(Buffer.from(secret).toString('utf8')), '[скрыто]') : error.message;
  return detail.slice(0, limit) || 'Ошибка резервного копирования';
}

async function check(source: DatabaseSource, directory: string) {
  switch (source.engine) {
    case 'postgres': return checkPostgres(source, directory);
    case 'mysql':
    case 'mariadb': return checkMySql(source, directory);
    case 'mongodb': return checkMongo(source);
    case 'qdrant': return checkQdrant(source);
    case 'chroma': return checkChroma(source);
  }
}

function targetOf(args: Args) { return { id: idOf(args.storageId), profile: parseProfile(args.profile), s3Path: args.s3Path }; }

@Injectable()
export class DirectBackupService {
  private readonly runner: OperationRunner<Kind>;

  constructor(private readonly archives: LocalArchives, private readonly storage: S3StorageService,
    private readonly ssh: SshConnections, private readonly nodes: NodesService) {
    this.runner = new OperationRunner(new ReceiptStore(join(stateDirectory, 'direct-backup-receipts')), {
      publishes: (kind) => kind === 'dump' || kind === 'copy_panel',
      readManifest: (id) => archives.readManifest(id), cleanStaging: (id) => archives.cleanStaging(id),
    }, 'Панель перезапустилась во время операции', (code) => new ApiError(409, code));
  }

  validateSsh(id: string) { return this.ssh.settings(id); }

  private async connect<T>(source: DatabaseSource, action: (source: DatabaseSource) => Promise<T>) {
    if (!source.sshConnectionId) return action(source);
    return throughSsh(await this.ssh.settings(source.sshConnectionId), source, action);
  }

  async checkSource(input: Args): Promise<{ ok: true }> {
    const source = parseDirectSource(input);
    const directory = await mkdtemp(join(tmpdir(), 'safekeep-check-'));
    try {
      if (source.engine === 's3') await checkS3Source(source);
      else await this.connect(source, (target) => check(target, directory));
      return { ok: true };
    } catch (error) { throw new ApiError(422, sourceError(error, source, 800)); }
    finally { await rm(directory, { recursive: true, force: true }); }
  }

  async call<T>(method: CommandMethod, args: Args): Promise<T> {
    return await dispatchCommand(method as CommandMethod, args, {
      start: (input) => this.start(input),
      status: (id) => this.runner.status(id),
      checkSource: (source) => this.checkSource(source as Args),
      verifyLocal: async (input) => {
        const expected = parseArchive(input.archive);
        const local = await this.archives.readManifest(idOf(input.runId));
        return archiveMatches(local, expected);
      },
    }, this.storage, { id: idOf, archive: parseArchive, profile: parseProfile, error: (code) => new ApiError(400, code), namedPathsByDefault: true }) as T;
  }

  private start(args: Args) {
    const id = idOf(args.id);
    const runId = idOf(args.runId);
    const kind = kindOf(args.kind);
    if (kind === 'dump' && id !== runId) throw new ApiError(400, 'invalid_kind');
    let source: Source | null = null;
    return this.runner.start(id, runId, kind, () => {
      source = kind === 'dump' ? parseDirectSource(args.source) : null;
      return () => this.run(kind, runId, args, source);
    }, (error) => error instanceof ApiError ? sourceError(error, source) :
      kind === 'upload' || kind === 'delete_cloud' ? s3Error(error) : sourceError(error, source));
  }

  private async run(kind: Kind, runId: string, args: Args, source: Source | null) {
    if (source) return this.archives.publish(runId, source.engine, (staging, destination) =>
      source.engine === 's3' ? dumpS3Source(source, staging, destination) : this.connect(source, (target) => dumpDatabase(target, staging, destination)));
    const archive = parseArchive(args.archive);
    if (kind === 'copy_panel') {
      const existing = await this.archives.readManifest(runId);
      if (archiveMatches(existing, archive)) return { copied: true };
      const response = await this.nodes.openArchive(idOf(args.sourceNodeId), runId, archive.file, new Headers(), AbortSignal.timeout(6 * 60 * 60_000), false);
      if (response.status !== 200 || !response.body) {
        await response.body?.cancel();
        throw new ApiError(502, response.status === 404 ? 'Нода не отдала локальный архив. Проверьте копию и версию ноды' : `Нода вернула HTTP ${response.status}`);
      }
      await this.archives.receive(runId, args.archive as Record<string, unknown>, Readable.fromWeb(response.body as import('node:stream/web').ReadableStream));
      return { copied: true };
    }
    const stored = () => ({ jobId: idOf(args.jobId), target: targetOf(args) });
    return applyStoredArchive({
      action: kind === 'upload' ? 'upload' : kind === 'delete_local' || kind === 'delete_panel' ? 'delete_local' : 'expire',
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
      missing: () => { throw new ApiError(409, 'local_archive_missing'); },
    });
  }
}
