import { Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ApiError } from '../../common/http.ts';
import { panelDisk as readPanelDisk } from '../../common/panel-archive.ts';
import { NodesService } from '../nodes/nodes.service.ts';
import { StorageService } from '../storage/storage.service.ts';
import { MonitoringRepository, panelMonitorId, type StorageUsage, type ThresholdTarget } from './monitoring.repository.ts';

const gib = 1024 ** 3;
const formatSize = (bytes: number) => new Intl.NumberFormat('ru', { maximumFractionDigits: 2 }).format(bytes / gib) + ' ГиБ';

@Injectable()
export class MonitoringService implements OnApplicationBootstrap, OnModuleDestroy {
  private timers: ReturnType<typeof setInterval>[] = [];
  private checkingNodes = false;
  private checkingStorage = false;
  private checkingPanel = false;
  private stopping = false;

  constructor(private readonly repository: MonitoringRepository, private readonly nodes: NodesService, private readonly storage: StorageService) {}

  onApplicationBootstrap() {
    this.timers = [setInterval(() => void this.inspectNodes(), 30_000), setInterval(() => void this.inspectStorage(), 60_000), setInterval(() => void this.inspectPanel(), 30_000)];
    void this.inspectPanel();
    for (const timer of this.timers) timer.unref();
  }

  onModuleDestroy() { this.stopping = true; this.timers.forEach(clearInterval); }

  private validateTarget(kind: ThresholdTarget, id: string) {
    if (kind === 'node') return this.nodes.read(id);
    if (kind === 'storage') return this.storage.read(id);
    if (kind === 'panel' && id === panelMonitorId) return;
    throw new ApiError(404, 'Порог не найден');
  }

  async settings(kind: ThresholdTarget, id: string) {
    await this.validateTarget(kind, id);
    const limit = await this.repository.limit(kind, id);
    return { limitGiB: limit ? Number(limit.limitBytes) / gib : null,
      thresholdExceeded: limit ? await this.repository.thresholdExceeded(kind, id) : false,
      usage: kind === 'storage' ? await this.repository.usage(id) ?? null : null,
      ...(kind === 'panel' ? { disk: this.panelDisk() } : {}) };
  }

  async save(kind: ThresholdTarget, id: string, { limitGiB }: Record<string, unknown>) {
    await this.validateTarget(kind, id);
    if (limitGiB !== null && (typeof limitGiB !== 'number' || !Number.isFinite(limitGiB) || limitGiB < 0.01 || limitGiB > 1_000_000)) {
      throw new ApiError(400, 'Укажите порог от 0,01 до 1 000 000 ГиБ или оставьте поле пустым');
    }
    await this.repository.setLimit(kind, id, limitGiB === null ? null : BigInt(Math.round(limitGiB * gib)), null);
    if (kind === 'node') void this.inspectNodes();
    else if (kind === 'panel') void this.inspectPanel();
    else void this.inspectStorage();
    return this.settings(kind, id);
  }

  private async inspectNodes() {
    if (this.checkingNodes || this.stopping) return;
    this.checkingNodes = true;
    try {
      const nodes = (await this.nodes.list()).filter((node) => node.info);
      for (let i = 0; !this.stopping && i < nodes.length; i += 8) {
        await Promise.all(nodes.slice(i, i + 8).map(async (node) => {
          await this.repository.observe('connection', node.id, !node.connected, `Нода недоступна\n${node.name}`, `Связь с нодой восстановлена\n${node.name}`);
          if (!node.connected) return;
          const disk = await this.nodes.refreshInfo(node.id).catch(() => undefined);
          const limit = await this.repository.limit('node', node.id);
          if (!disk || !limit || this.stopping) return;
          const suffix = `${node.name}\nСвободно ${formatSize(disk.availableBytes)}. Минимум ${formatSize(Number(limit.limitBytes))}.`;
          await this.repository.observe('node', node.id, BigInt(disk.availableBytes) < limit.limitBytes, `Мало места на диске ноды\n${suffix}`, `Свободное место на ноде восстановилось\n${suffix}`);
        }));
      }
    } catch { console.error('Node monitoring failed'); }
    finally { this.checkingNodes = false; }
  }

  private panelDisk() {
    try { return readPanelDisk(); }
    catch { return null; }
  }

  private async inspectPanel() {
    if (this.checkingPanel || this.stopping) return;
    this.checkingPanel = true;
    try {
      const disk = this.panelDisk();
      const limit = await this.repository.limit('panel', panelMonitorId);
      if (!disk || !limit || this.stopping) return;
      const suffix = `Свободно ${formatSize(disk.availableBytes)}. Минимум ${formatSize(Number(limit.limitBytes))}.`;
      await this.repository.observe('panel', panelMonitorId, BigInt(disk.availableBytes) < limit.limitBytes, `Мало места на диске панели\n${suffix}`, `Свободное место на панели восстановилось\n${suffix}`);
    } catch { console.error('Panel disk monitoring failed'); }
    finally { this.checkingPanel = false; }
  }

  private async inspectStorage() {
    if (this.checkingStorage || this.stopping) return;
    this.checkingStorage = true;
    try {
      for (const item of await this.repository.dueStorage()) {
        if (this.stopping) return;
        let usage: StorageUsage;
        try {
          const value = await this.storage.usage(item.id);
          if (value && 'error' in value) throw new ApiError(502, value.error);
          if (!Number.isSafeInteger(value?.bytes) || value.bytes < 0 || !Number.isSafeInteger(value.objects) || value.objects < 0) {
            throw new ApiError(502, 'Хранилище не ответило на запрос измерения');
          }
          usage = { bytes: value.bytes, objects: value.objects, measuredAt: Date.now() };
        } catch (error) { usage = { error: error instanceof ApiError ? error.message : 'Не удалось измерить объём', measuredAt: Date.now() }; }
        if (this.stopping) return;
        const limit = await this.repository.recordUsage(item.id, item.nodeId, usage);
        if (limit !== null && 'bytes' in usage) {
          const { name } = await this.storage.read(item.id);
          const suffix = `${name}\nАрхивы занимают ${formatSize(usage.bytes)}. Порог ${formatSize(Number(limit))}.`;
          await this.repository.observe('storage', item.id, BigInt(usage.bytes) > limit, `Достигнут порог объёма S3\n${suffix}`, `Объём S3 вернулся ниже порога\n${suffix}`);
        }
      }
    } catch { console.error('Storage monitoring failed'); }
    finally { this.checkingStorage = false; }
  }
}
