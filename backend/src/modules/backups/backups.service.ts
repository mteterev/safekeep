import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ApiError, isUuid } from '../../common/http.ts';
import { encryptSecret } from '../../common/secrets.ts';
import { Prisma } from '#prisma-client';
import { DirectBackupService } from '../direct-backup/direct-backup.service.ts';
import { NodesService } from '../nodes/nodes.service.ts';
import { ArchivesService } from '../archives/archives.service.ts';
import { jobView, runView } from './backup.views.ts';
import { BackupsRepository } from './backups.repository.ts';
import { policyOf } from '../archives/retention/retention-policy.ts';
import { nextSlot, parseSchedule } from './scheduling/cron.ts';
import { parseSource } from './sources.ts';

@Injectable()
export class BackupsService {
  constructor(private readonly repository: BackupsRepository, private readonly nodes: NodesService,
    private readonly archives: ArchivesService, private readonly direct: DirectBackupService) {}

  async list() {
    const [jobs, overview] = await Promise.all([this.repository.list(), this.repository.overview()]);
    const byId = new Map(overview.map((item) => [item.id, item]));
    return jobs.map((job) => {
      const item = byId.get(job.id);
      return { ...jobView(job), overview: { lastBackup: item?.lastBackup == null ? null : Number(item.lastBackup),
        delayed: Number(item?.delayed ?? 0), latestStatus: item?.latestStatus ?? null, failedCopies: Number(item?.failedCopies ?? 0) } };
    });
  }
  names(offset: number, limit: number) { return this.repository.listNames(offset, limit); }
  async name(id: string) { return (await this.read(id)).name; }

  private async read(id: string) {
    const job = await this.repository.find(id);
    if (!job) throw new ApiError(404, 'Задание не найдено');
    return job;
  }

  private async sourceTarget(input: Record<string, unknown>) {
    const source = parseSource(input);
    if (source.mode === 'direct') {
      if ('sshConnectionId' in source && source.sshConnectionId) await this.direct.validateSsh(source.sshConnectionId);
      return { source, nodeId: null };
    }

    if (!isUuid(input.nodeId)) throw new ApiError(400, 'Выберите ноду');
    const node = await this.nodes.read(input.nodeId);
    if (!node.remoteId) throw new ApiError(409, 'Сначала проверьте подключение ноды');
    const features = (node.lastInfo as { features?: string[] } | null)?.features;
    if (source.mode === 'docker-exec' && !features?.includes(`docker-exec:${source.engine}`)) {
      throw new ApiError(409, 'Нода не поддерживает выбранный режим Docker Exec. Обновите образ и проверьте подключение');
    }
    if (source.mode === 'node-network' && !features?.includes(`db:${source.engine}`)) {
      throw new ApiError(409, 'Обновите образ ноды и повторите проверку подключения для этой БД');
    }
    return { source, nodeId: node.id };
  }

  async checkSource(input: Record<string, unknown>) {
    const { source, nodeId } = await this.sourceTarget(input);
    if (nodeId === null) return this.direct.checkSource(source);
    return this.nodes.command<{ ok: true }>(nodeId, 'checkSource', { source }, 25_000);
  }

  previewSchedule(input: Record<string, unknown>) {
    const schedule = parseSchedule({ ...input, enabled: true });
    return { nextAt: nextSlot(schedule, isUuid(input.draftId) ? input.draftId : 'preview', new Date()).getTime() };
  }

  async create(input: Record<string, unknown>) {
    const { name } = input;
    if (typeof name !== 'string' || !name.trim() || name.length > 100) throw new ApiError(400, 'Укажите имя задания');
    const { source, nodeId } = await this.sourceTarget(input);
    const schedule = parseSchedule(input);
    const id = isUuid(input.draftId) ? input.draftId : randomUUID();
    const next = nextSlot(schedule, id, new Date());
    const policy = input.storage === undefined ? null : await this.archives.parsePolicy(input.storage, source.engine === 's3' ? source : undefined);
    if (nodeId === null && policy?.panelDays !== undefined) throw new ApiError(400, 'Панель доступна как назначение для задания ноды');
    try {
      const job = await this.repository.create({
        id, name: name.trim(), s3Name: name.trim(), nodeId, source: encryptSecret(JSON.stringify(source), id), ...schedule,
        nextAt: schedule.enabled ? next : null,
        storage: policy && (policy.localDays > 0 || policy.targets.length || policy.panelDays !== undefined) ? { create: { revision: 1, policy } } : undefined,
      }, policy?.targets ?? []);
      return jobView(job);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ApiError(409, 'Задание уже создано. Откройте его в списке заданий');
      }
      throw error;
    }
  }

  async schedule(id: string, input: Record<string, unknown>) {
    await this.read(id);
    const schedule = parseSchedule(input);
    const next = nextSlot(schedule, id, new Date());
    return jobView(await this.repository.updateSchedule(id, { ...schedule, nextAt: schedule.enabled ? next : null }));
  }

  async rename(id: string, name: unknown) {
    if (typeof name !== 'string' || !name.trim() || name.length > 100) throw new ApiError(400, 'Укажите имя задания');
    return jobView(await this.repository.rename(id, name.trim()));
  }

  async manual(id: string, requestId: unknown) {
    const job = await this.read(id);
    if (!isUuid(requestId)) throw new ApiError(400, 'Укажите идентификатор ручного запроса');
    return runView(await this.repository.manual(id, requestId), job);
  }

  async history(id: string) {
    const job = await this.read(id);
    return { name: job.name, enabled: job.enabled, deletionMode: job.deletionMode,
      runs: (await this.repository.history(id)).map((run) => runView(run, job)), nextAt: job.nextAt?.getTime() ?? null,
      timezone: job.timezone, storage: policyOf(job.storage) };
  }

  async runDetails(id: string) {
    const run = await this.repository.run(id);
    if (!run) throw new ApiError(404, 'Запуск не найден');
    return { jobId: run.jobId, deletionMode: run.job.deletionMode, ...runView(run, run.job) };
  }
}
