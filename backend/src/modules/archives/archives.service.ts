import { Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { contentDisposition, downloadFilename, s3ObjectName } from '@safekeep/engine/download-name.js';
import { sendFile } from '../../common/file-download.ts';
import { ApiError, isUuid } from '../../common/http.ts';
import { decryptSecret, encryptSecret } from '../../common/secrets.ts';
import { ExecutionTargets } from '../execution-targets/execution-targets.service.ts';
import { StorageService } from '../storage/storage.service.ts';
import { LocalArchives } from '../direct-backup/local-archives.ts';
import { NodesService } from '../nodes/nodes.service.ts';
import type { S3Source } from '@safekeep/engine/engines/s3.js';
import { parseManifest } from './archive-manifest.ts';
import { ArchivesRepository } from './archives.repository.ts';
import { parseRetention, policyOf, type RetentionPolicy } from './retention/retention-policy.ts';
import { RetentionRepository } from './retention/retention.repository.ts';

@Injectable()
export class ArchivesService {
  constructor(private readonly repository: ArchivesRepository, private readonly retention: RetentionRepository,
    private readonly storage: StorageService, private readonly targets: ExecutionTargets,
    private readonly local: LocalArchives, private readonly nodes: NodesService) {}

  async parsePolicy(input: unknown, source?: S3Source): Promise<RetentionPolicy> {
    const settings = parseRetention(input);
    await Promise.all(settings.targets.map(({ id }) => this.storage.active(id)));
    if (source) {
      await Promise.all(settings.targets.map(async ({ id }) => {
        const target = await this.storage.profile(id);
        const prefix = [target.prefix, 'safekeep', ''].filter((part, index) => part || index === 2).join('/');
        if (target.endpoint === source.profile.endpoint && target.bucket === source.profile.bucket &&
            (prefix.startsWith(source.profile.prefix) || source.profile.prefix.startsWith(prefix))) {
          throw new ApiError(400, 'Префикс назначения пересекается с источником S3. Выберите другой бакет или префикс');
        }
      }));
    }
    return settings;
  }

  async preview(jobId: string, input: Record<string, unknown>) {
    const job = await this.repository.job(jobId);
    if (!job) throw new ApiError(404, 'Задание не найдено');
    const { revision } = policyOf(job.storage);
    if (input.revision !== revision) throw new ApiError(409, 'Настройки уже изменились. Обновите страницу');
    const source = JSON.parse(decryptSecret(job.source, jobId));
    const settings = await this.parsePolicy(input, source.engine === 's3' ? source : undefined);
    const counts = await this.retention.preview(jobId, settings);
    const token = encryptSecret(JSON.stringify({ settings, revision, expires: Date.now() + 5 * 60_000 }), `storage-preview:${jobId}`);
    const targets = await Promise.all(counts.targets.map(async (target) => ({ ...target, name: (await this.storage.read(target.id)).name })));
    return { local: counts.local, panel: counts.panel, targets, token };
  }

  async save(jobId: string, input: Record<string, unknown>) {
    if (!await this.repository.job(jobId)) throw new ApiError(404, 'Задание не найдено');
    if (typeof input.token !== 'string') throw new ApiError(400, 'Сначала проверьте, какие копии затронет изменение');
    let preview: { settings: RetentionPolicy; revision: number; expires: number };
    try { preview = JSON.parse(decryptSecret(input.token, `storage-preview:${jobId}`)); }
    catch { throw new ApiError(400, 'Повторите предварительную проверку'); }
    if (preview.expires <= Date.now()) throw new ApiError(409, 'Повторите предварительную проверку');
    return this.retention.save(jobId, await this.parsePolicy(preview.settings), preview.revision);
  }

  private async run(jobId: string, runId: string) {
    const run = isUuid(runId) ? await this.repository.run(jobId, runId) : null;
    if (!run) throw new ApiError(404, 'Запуск не найден');
    return run;
  }

  async retry(jobId: string, runId: string, requestId: unknown, storageId?: unknown) {
    if (!isUuid(requestId)) throw new ApiError(400, 'Укажите идентификатор повтора');
    if (storageId !== undefined && storageId !== 'panel' && !isUuid(storageId)) throw new ApiError(400, 'Выберите место хранения');
    return this.retention.retry(runId, (await this.run(jobId, runId)).job.nodeId, requestId, isUuid(storageId) ? storageId : null, storageId === 'panel');
  }

  async download(jobId: string, runId: string, storageId: string, file?: string) {
    if (!isUuid(storageId)) throw new ApiError(400, 'Выберите S3-хранилище');
    const run = await this.run(jobId, runId);
    if (!await this.repository.copyAvailable(runId, storageId)) throw new ApiError(404, 'Облачная копия недоступна');
    const manifest = parseManifest(run.manifest);
    if (!manifest || (file !== undefined && file !== 'manifest.json' && file !== manifest.file)) throw new ApiError(400, 'Выберите объект архива');
    const profile = await this.storage.profile(storageId);
    const stored = file ?? manifest.file;
    const method = run.s3Path && run.job.nodeId !== null ? 'downloadS3Named' : 'download';
    const result = await this.targets.command<{ url?: string; expiresIn?: number }>(run.job.nodeId, method, {
      jobId, runId, storageId, profile, s3Path: run.s3Path, file: stored,
      downloadName: s3ObjectName(run.s3Path, stored) === stored ? downloadFilename(run.job.name, run.createdAt, run.job.timezone, stored) : s3ObjectName(run.s3Path, stored),
    });
    if (typeof result?.url !== 'string' || !/^https?:\/\//.test(result.url) ||
        typeof result.expiresIn !== 'number' || !Number.isSafeInteger(result.expiresIn) || result.expiresIn <= 0) {
      throw new ApiError(502, 'Исполнитель вернул некорректную ссылку');
    }
    return { url: result.url, expiresIn: result.expiresIn };
  }

  async downloadLocal(jobId: string, runId: string, file: string, request: Request, response: Response) {
    const run = await this.run(jobId, runId);
    const manifest = parseManifest(run.manifest);
    const panelCopy = request.query.copy === 'panel';
    const available = panelCopy ? run.archive?.panelCopiedAt && !run.archive.panelDeletedAt : run.archive?.createdAt && !run.archive.localDeleted;
    if (!available || !manifest || (file !== manifest.file && file !== 'manifest.json')) {
      throw new ApiError(404, 'Локальная копия недоступна');
    }
    const objectName = s3ObjectName(run.s3Path, file);
    const downloadName = objectName === file ? downloadFilename(run.job.name, run.createdAt, run.job.timezone, file) : objectName;
    if (panelCopy || run.job.nodeId === null) {
      try { await sendFile(join(this.local.directory(runId), file), downloadName, request, response); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new ApiError(404, 'Локальная копия недоступна');
        throw error;
      }
      return;
    }
    const abort = new AbortController();
    const disconnect = () => abort.abort();
    response.once('close', disconnect);
    try {
      const headers = new Headers();
      for (const name of ['range', 'if-range']) {
        const value = request.get(name);
        if (value) headers.set(name, value);
      }
      const result = await this.nodes.openArchive(run.job.nodeId, runId, file, headers, abort.signal, request.method === 'HEAD');
      if (!result.ok && result.status !== 416) {
        await result.body?.cancel();
        if (result.status === 404) throw new ApiError(404, 'Локальная копия недоступна. Проверьте архив и версию ноды');
        throw new ApiError(502, `Нода вернула HTTP ${result.status}`);
      }
      response.status(result.status);
      for (const key of ['accept-ranges', 'last-modified', 'content-length', 'content-range', 'content-type']) {
        const value = result.headers.get(key);
        if (value) response.set(key, value);
      }
      response.set('Content-Disposition', contentDisposition(downloadName));
      if (!result.body) { response.end(); return; }
      await pipeline(Readable.fromWeb(result.body as import('node:stream/web').ReadableStream), response).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('Node download failed', error.code);
      });
    } finally { response.off('close', disconnect); }
  }

}
