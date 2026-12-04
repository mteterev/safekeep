import { Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { decryptSecret, initializeSecrets } from '../common/secrets.ts';
import { PrismaClient } from '#prisma-client';
import { databasePath } from './location.ts';
import { sqliteAdapter } from './sqlite.adapter.ts';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnApplicationShutdown {
  constructor() {
    super({ adapter: sqliteAdapter(databasePath) });
  }

  async onModuleInit() {
    await this.$connect();
    await this.$queryRaw`PRAGMA journal_mode = WAL`;
    await this.$executeRaw`PRAGMA foreign_keys = ON`;
    const [node, storage, job, telegram, ssh] = await Promise.all([
      this.node.findFirst({ select: { id: true, secret: true } }), this.storage.findFirst({ select: { id: true, profile: true } }),
      this.backupJob.findFirst({ select: { id: true, source: true } }), this.telegramConfig.findFirst({ select: { token: true } }),
      this.sshConnection.findFirst({ select: { id: true, settings: true } }),
    ]);
    initializeSecrets(!!(node || storage || job || telegram || ssh));
    try {
      if (node) decryptSecret(node.secret, node.id);
      if (storage) decryptSecret(storage.profile, storage.id);
      if (job) decryptSecret(job.source, job.id);
      if (telegram) decryptSecret(telegram.token, 'telegram:bot');
      if (ssh) decryptSecret(ssh.settings, ssh.id);
    } catch {
      throw new Error('Panel master key cannot decrypt existing credentials. Restore the original key.');
    }
  }

  async onApplicationShutdown() { await this.$disconnect(); }
}
