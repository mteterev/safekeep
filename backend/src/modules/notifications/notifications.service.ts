import { Injectable } from '@nestjs/common';
import type { NotificationKind, Prisma, TelegramDelivery } from '#prisma-client';
import { PrismaService } from '../../database/prisma.service.ts';

@Injectable()
export class NotificationsService {
  constructor(private readonly db: PrismaService) {}

  async enqueue(tx: Prisma.TransactionClient, eventId: string, kind: NotificationKind, text: string) {
    const config = await tx.telegramConfig.findUnique({ where: { id: 1 }, select: { botId: true } });
    if (!config) return;
    const recipients = await tx.telegramLink.findMany({ where: { botId: config.botId, ...(kind === 'success' && { mode: 'all' }) } });
    for (const { userId, botId, chatId } of recipients) {
      await tx.telegramDelivery.upsert({ where: { eventId_userId: { eventId, userId } }, update: {},
        create: { eventId, userId, botId, chatId, kind, text: text.slice(0, 3500), nextAt: new Date() } });
    }
  }

  due(botId: bigint) {
    return this.db.telegramDelivery.findMany({ where: { botId, finishedAt: null, nextAt: { lte: new Date() } },
      orderBy: { nextAt: 'asc' }, take: 12 });
  }

  async runIdForEvent(eventId: string) {
    return (await this.db.execution.findUnique({ where: { id: eventId }, select: { runId: true } }))?.runId;
  }

  finish(item: TelegramDelivery, retryMs?: number) {
    const now = Date.now();
    return this.db.telegramDelivery.updateMany({ where: { eventId: item.eventId, userId: item.userId, chatId: item.chatId, finishedAt: null },
      data: { attempts: { increment: 1 }, nextAt: new Date(now + (retryMs ?? 0)), finishedAt: retryMs === undefined ? new Date(now) : null } });
  }
}
