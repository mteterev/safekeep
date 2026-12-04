import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { decryptSecret, encryptSecret } from '../../common/secrets.ts';
import type { NotificationMode } from '#prisma-client';
import { PrismaService } from '../../database/prisma.service.ts';

const scope = 'telegram:bot';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class TelegramRepository {
  constructor(private readonly db: PrismaService) {}

  config() { return this.db.telegramConfig.findUnique({ where: { id: 1 }, select: { botId: true, username: true } }); }

  async token() {
    const config = await this.db.telegramConfig.findUnique({ where: { id: 1 }, select: { token: true } });
    return config ? decryptSecret(config.token, scope) : null;
  }

  save(botId: bigint, username: string, token: string) {
    const config = { botId, username, token: encryptSecret(token, scope) };
    return this.db.telegramConfig.upsert({ where: { id: 1 }, create: { id: 1, ...config }, update: config });
  }

  async createCode(userId: number, config: { botId: bigint; username: string }) {
    const code = randomBytes(18).toString('base64url');
    const expiresAt = new Date(Date.now() + 10 * 60_000);
    const data = { hash: digest(code), botId: config.botId, expiresAt };
    await this.db.telegramCode.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    return { code, expiresAt: expiresAt.getTime(), url: `https://t.me/${config.username}?start=${code}` };
  }

  async mode(userId: number, botId: bigint) {
    return (await this.db.telegramLink.findUnique({ where: { userId, botId }, select: { mode: true } }))?.mode ?? null;
  }

  async link(botId: bigint, chatId: bigint) {
    if ((await this.config())?.botId !== botId) return null;
    return this.db.telegramLink.findUnique({ where: { botId_chatId: { botId, chatId } } });
  }

  async bind(botId: bigint, chatId: bigint, code: string) {
    if (!/^[\w-]{24}$/.test(code)) return false;
    return this.db.$transaction(async (tx) => {
      const config = await tx.telegramConfig.findUnique({ where: { id: 1, botId } });
      if (!config) return false;
      const pending = await tx.telegramCode.findUnique({ where: { hash: digest(code), botId, expiresAt: { gt: new Date() } } });
      if (!pending) return false;
      const existing = await tx.telegramLink.findUnique({ where: { botId_chatId: { botId, chatId } } });
      if (existing && existing.userId !== pending.userId) return false;
      await tx.telegramCode.delete({ where: { hash: pending.hash } });
      await tx.telegramLink.upsert({ where: { userId: pending.userId }, create: { userId: pending.userId, botId, chatId }, update: { botId, chatId } });
      await tx.telegramDelivery.deleteMany({ where: { userId: pending.userId, finishedAt: null, OR: [{ botId: { not: botId } }, { chatId: { not: chatId } }] } });
      return true;
    });
  }

  changeMode(userId: number, mode: NotificationMode) {
    return this.db.$transaction(async (tx) => {
      const current = await tx.telegramConfig.findUnique({ where: { id: 1 } });
      if (!current) return false;
      const changed = await tx.telegramLink.updateMany({ where: { userId, botId: current.botId }, data: { mode } });
      if (changed.count && mode === 'warnings') await tx.telegramDelivery.deleteMany({ where: { userId, kind: 'success', finishedAt: null } });
      return changed.count > 0;
    });
  }

  async unlink(userId: number) {
    await this.db.$transaction([
      this.db.telegramCode.deleteMany({ where: { userId } }),
      this.db.telegramDelivery.deleteMany({ where: { userId, finishedAt: null } }),
      this.db.telegramLink.deleteMany({ where: { userId } }),
    ]);
  }
}
