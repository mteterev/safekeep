import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ApiError } from '../../common/http.ts';
import type { MonitorKind, Prisma } from '#prisma-client';
import { PrismaService } from '../../database/prisma.service.ts';
import { NotificationsService } from '../notifications/notifications.service.ts';

export const panelMonitorId = 'panel';
export type ThresholdTarget = Exclude<MonitorKind, 'connection'>;
export type StorageUsage = { bytes: number; objects: number; measuredAt: number } | { error: string; measuredAt: number };

function monitoredResource(tx: Prisma.TransactionClient, kind: MonitorKind, id: string) {
  if (kind === 'panel') return Promise.resolve(id === panelMonitorId ? { id } : null);
  return kind === 'storage' ? tx.storage.findUnique({ where: { id, deletionMode: null }, select: { id: true } }) :
    tx.node.findUnique({ where: { id }, select: { id: true } });
}

@Injectable()
export class MonitoringRepository {
  constructor(private readonly db: PrismaService, private readonly notifications: NotificationsService) {}

  limit(kind: ThresholdTarget, id: string) {
    return this.db.monitoringLimit.findUnique({ where: { kind_id: { kind, id } } });
  }

  async usage(id: string) { return (await this.db.storageUsage.findUnique({ where: { id } }))?.value as StorageUsage | undefined; }

  async thresholdExceeded(kind: ThresholdTarget, id: string) {
    return (await this.db.monitoringState.findUnique({ where: { kind_id: { kind, id } } }))?.issue ?? false;
  }

  setLimit(kind: ThresholdTarget, id: string, limitBytes: bigint | null, nodeId: string | null) {
    return this.db.$transaction(async (tx) => {
      if (!await monitoredResource(tx, kind, id) || (nodeId && !await monitoredResource(tx, 'node', nodeId))) {
        throw new ApiError(409, 'Ресурс мониторинга удалён или ожидает очистки');
      }
      const key = { kind_id: { kind, id } };
      const previous = await tx.monitoringLimit.findUnique({ where: key });
      if ((previous?.limitBytes ?? null) === limitBytes && (previous?.nodeId ?? null) === nodeId) return;
      if (limitBytes === null) {
        await tx.monitoringLimit.deleteMany({ where: { kind, id } });
        await tx.monitoringState.deleteMany({ where: { kind, id } });
      } else {
        await tx.monitoringLimit.upsert({ where: key, create: { kind, id, nodeId, limitBytes }, update: { nodeId, limitBytes } });
      }
      if (kind === 'storage') await tx.storageUsage.deleteMany({ where: { id } });
    });
  }

  observe(kind: MonitorKind, id: string, issue: boolean, warning: string, recovery: string) {
    return this.db.$transaction(async (tx) => {
      if (!await monitoredResource(tx, kind, id)) return;
      const key = { kind_id: { kind, id } };
      const previous = await tx.monitoringState.findUnique({ where: key });
      if (previous?.issue === issue) return;
      await tx.monitoringState.upsert({ where: key, create: { kind, id, issue }, update: { issue } });
      if (previous || issue) await this.notifications.enqueue(tx, randomUUID(), 'warning', issue ? warning : recovery);
    });
  }

  async dueStorage() {
    const limits = await this.db.monitoringLimit.findMany({ where: { kind: 'storage' } });
    const recent = await this.db.storageUsage.findMany({ where: { measuredAt: { gt: new Date(Date.now() - 300_000) } }, select: { id: true } });
    const measured = new Set(recent.map(({ id }) => id));
    return limits.filter(({ id }) => !measured.has(id));
  }

  recordUsage(id: string, nodeId: string | null, value: StorageUsage) {
    return this.db.$transaction(async (tx) => {
      const current = await tx.monitoringLimit.findUnique({ where: { kind_id: { kind: 'storage', id }, nodeId } });
      if (!current) return null;
      const data = { value, measuredAt: new Date(value.measuredAt) };
      await tx.storageUsage.upsert({ where: { id }, create: { id, ...data }, update: data });
      return current.limitBytes;
    });
  }
}
