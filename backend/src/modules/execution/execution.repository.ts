import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma, type CommandStatus, type Execution } from '#prisma-client';
import { PrismaService } from '../../database/prisma.service.ts';
import type { Receipt } from '../nodes/node-connections.ts';
import { NotificationsService } from '../notifications/notifications.service.ts';
import { parseManifest } from '../archives/archive-manifest.ts';
import { RetentionRepository } from '../archives/retention/retention.repository.ts';

const inFlight: CommandStatus[] = ['sending', 'running'];
const actionable: CommandStatus[] = ['pending', ...inFlight];
const deletions = ['delete_local', 'delete_panel', 'delete_cloud'] as const;
const failureReasons: Record<string, string> = {
  local_archive_missing: 'Локальный файл недоступен. Создайте новый бэкап.',
  invalid_archive: 'Исполнитель получил некорректный манифест.',
  invalid_method: 'Исполнитель не поддерживает эту команду. Проверьте версию ноды.',
  ArchiveVerificationFailed: 'Контрольная сумма или размер загруженного архива не совпали.',
  ManifestVerificationFailed: 'Размер загруженного манифеста не совпал.',
  ENOSPC: 'На диске исполнителя закончилось место.',
  AccessDenied: 'S3 отклонил запрос. Проверьте права ключа на бакет и префикс.',
  NoSuchBucket: 'Бакет S3 не найден.',
};

function validDate(value: number | undefined) { return value !== undefined && Number.isFinite(value) ? new Date(value) : new Date(); }

@Injectable()
export class ExecutionRepository {
  constructor(private readonly db: PrismaService, private readonly retention: RetentionRepository, private readonly notifications: NotificationsService) {}

  targets() {
    return this.db.execution.groupBy({ by: ['nodeId'], where: { state: { in: actionable } } });
  }

  find(id: string) { return this.db.execution.findUnique({ where: { id } }); }
  active(nodeId: string | null) { return this.db.execution.findMany({ where: { nodeId, state: { in: inFlight } }, orderBy: { seq: 'asc' } }); }

  pending(nodeId: string | null, take: number, allowDumps: boolean) {
    return this.db.execution.findMany({ where: { nodeId, state: 'pending', ...(allowDumps ? {} : { kind: { not: 'dump' } }) }, orderBy: { seq: 'asc' }, take });
  }

  commandSource(runId: string) {
    return this.db.backupRun.findUniqueOrThrow({ where: { id: runId }, select: { manifest: true, s3Path: true, job: { select: { id: true, source: true, nodeId: true } } } });
  }

  deletionCopies(runId: string) {
    return this.db.archiveCatalog.findUniqueOrThrow({ where: { runId }, select: {
      panelCopiedAt: true, panelDeletedAt: true, run: { select: { s3Path: true, job: { select: { id: true, deletionMode: true } } } },
      copies: { where: { uploadedAt: { not: null }, expiredAt: null, retentionError: null }, select: { storageId: true } },
    } });
  }

  async start(command: Execution) {
    return this.db.$transaction(async (tx) => {
      const current = await tx.execution.findUnique({ where: { id: command.id },
        select: { state: true, storage: { select: { deletionMode: true } }, run: { select: { job: { select: { deletionMode: true } } } } } });
      if (!current || (current.state !== 'pending' && current.state !== 'sending')) return false;
      const removingJob = current.run.job.deletionMode;
      if ((command.kind === 'dump' && removingJob) ||
          ((command.kind === 'upload' || command.kind === 'copy_panel') && (removingJob === 'immediate' || current.storage?.deletionMode))) {
        await tx.execution.update({ where: { id: command.id }, data: { state: 'cancelled', finishedAt: new Date() } });
        if (command.kind === 'dump') await tx.backupRun.update({ where: { id: command.runId }, data: { status: 'cancelled' } });
        return false;
      }
      if (command.kind.startsWith('delete_') && current.state === 'pending' &&
          await tx.execution.findFirst({ where: { runId: command.runId, kind: { in: [...deletions] }, state: { in: inFlight } }, select: { id: true } })) return false;
      if (command.kind.startsWith('delete_') && current.state === 'pending' && !await this.retention.canDelete(tx, command)) {
        await tx.execution.update({ where: { id: command.id }, data: { state: 'cancelled' } });
        return false;
      }
      await tx.execution.update({ where: { id: command.id }, data: { state: 'sending' } });
      if (command.kind === 'dump') await tx.backupRun.update({ where: { id: command.runId }, data: { status: 'queued' } });
      return true;
    });
  }

  retryDelivery(id: string) {
    return this.db.execution.updateMany({ where: { id, state: 'sending' }, data: { state: 'pending' } });
  }

  accept(nodeId: string | null, receipt: Receipt) {
    return this.db.$transaction(async (tx) => {
      const command = await tx.execution.findUnique({ where: { id: receipt.id, nodeId, state: { in: inFlight } } });
      if (!command || command.runId !== receipt.runId || command.kind !== receipt.kind ||
          !['running', 'succeeded', 'failed', 'interrupted'].includes(receipt.state)) return;
      if (receipt.state === 'running' && command.state === 'running') return;

      const manifest = command.kind === 'dump' && receipt.state === 'succeeded' ? parseManifest(receipt.result) : null;
      const missingManifest = command.kind === 'dump' && receipt.state === 'succeeded' && !manifest;
      const state = missingManifest ? 'failed' : receipt.state;
      const error = missingManifest ? 'Исполнитель вернул некорректный манифест' : receipt.error ??
        (state === 'interrupted' ? 'Операция прервана' : state === 'failed' ? 'Ошибка операции' : null);
      const startedAt = validDate(receipt.startedAt);
      const finishedAt = state === 'running' ? null : validDate(receipt.finishedAt);

      const accepted = await tx.execution.updateMany({ where: { id: command.id, state: command.state }, data: { state, error, startedAt, finishedAt } });
      if (!accepted.count) return;
      if (command.kind === 'dump') {
        await tx.backupRun.update({ where: { id: command.runId }, data: { status: state, error, manifest: manifest ?? Prisma.DbNull } });
        if (manifest) {
          const archive = await tx.archiveCatalog.update({ where: { runId: command.runId }, data: { createdAt: new Date(manifest.createdAt) },
            include: { run: { select: { job: { select: { deletionMode: true } } } },
              copies: { where: { storage: { deletionMode: null } }, select: { storageId: true } } } });
          if (archive.run.job.deletionMode !== 'immediate' && archive.copies.length) await tx.execution.createMany({ data: archive.copies.map(({ storageId }) => ({
            id: randomUUID(), runId: command.runId, nodeId, storageId, kind: 'upload', createdAt: new Date(),
          })) });
          if (archive.run.job.deletionMode !== 'immediate' && archive.panelDays !== null && nodeId !== null) {
            await tx.execution.create({ data: { id: randomUUID(), runId: command.runId, kind: 'copy_panel' } });
          }
        }
      }
      if (command.kind === 'delete_local' && finishedAt) {
        await tx.archiveCatalog.update({ where: { runId: command.runId }, data: { localDeleted: state === 'succeeded' ? finishedAt : null, localError: error } });
      }
      if (finishedAt && (command.kind === 'copy_panel' || command.kind === 'delete_panel')) {
        await tx.archiveCatalog.update({ where: { runId: command.runId }, data: {
          ...(command.kind === 'copy_panel' && state === 'succeeded' ? { panelCopiedAt: finishedAt } : {}),
          ...(command.kind === 'delete_panel' && state === 'succeeded' ? { panelDeletedAt: finishedAt } : {}),
          panelError: error,
        } });
      }
      if (command.kind === 'upload' && error === 'local_archive_missing') {
        await tx.archiveCatalog.update({ where: { runId: command.runId }, data: { localDeleted: new Date(), localError: 'Локальный архив недоступен' } });
      }
      if (command.storageId && finishedAt && (command.kind === 'upload' || command.kind === 'delete_cloud')) {
        const key = { runId: command.runId, storageId: command.storageId };
        if (command.kind === 'upload' && state === 'succeeded') {
          await tx.cloudCatalog.update({ where: { runId_storageId: key }, data: { uploadedAt: finishedAt } });
        }
        if (command.kind === 'delete_cloud') {
          await tx.cloudCatalog.update({ where: { runId_storageId: key }, data: { expiredAt: state === 'succeeded' ? finishedAt : null, retentionError: error } });
        }
      }
      if (finishedAt && (command.kind === 'copy_panel' || command.kind === 'upload' || command.kind === 'dump')) {
        const context = await tx.execution.findUniqueOrThrow({ where: { id: command.id },
          select: { run: { select: { job: { select: { name: true, node: { select: { name: true } } } } } }, storage: { select: { name: true } } } });
        const success = state === 'succeeded';
        const title = command.kind === 'dump'
          ? (success ? (context.run.job.node ? 'Архив создан на ноде' : 'Архив создан') : 'Ошибка резервного копирования')
          : command.kind === 'copy_panel' ? (success ? 'Копия сохранена на панели' : 'Ошибка копирования на панель')
            : success ? 'Бэкап загружен в S3' : 'Ошибка загрузки в S3';
        const place = command.kind === 'dump' ? context.run.job.node?.name : context.storage?.name;
        const reason = error ? failureReasons[error.split(' / ', 1)[0]] ?? error : null;
        const message = [title, context.run.job.name, place, reason].filter(Boolean).join('\n');
        await this.notifications.enqueue(tx, command.id, success ? 'success' : 'warning', message);
      }
    });
  }
}
