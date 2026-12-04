import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { BackupsModule } from '../backups/backups.module.ts';
import { ArchivesModule } from '../archives/archives.module.ts';
import { NotificationsModule } from '../notifications/notifications.module.ts';
import { TelegramActions } from './telegram-actions.service.ts';
import { TelegramBot } from './telegram-bot.service.ts';
import { TelegramController } from './telegram.controller.ts';
import { TelegramRepository } from './telegram.repository.ts';

@Module({ imports: [AuthModule, BackupsModule, ArchivesModule, NotificationsModule], controllers: [TelegramController],
  providers: [TelegramActions, TelegramBot, TelegramRepository] })
export class TelegramModule {}
