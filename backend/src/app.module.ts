import { Module } from '@nestjs/common';
import { HealthController } from './common/health.controller.ts';
import { DatabaseModule } from './database/database.module.ts';
import { AuthModule } from './modules/auth/auth.module.ts';
import { BackupsModule } from './modules/backups/backups.module.ts';
import { ExecutionModule } from './modules/execution/execution.module.ts';
import { MonitoringModule } from './modules/monitoring/monitoring.module.ts';
import { NodesModule } from './modules/nodes/nodes.module.ts';
import { PanelBackupModule } from './modules/panel-backup/panel-backup.module.ts';
import { StorageModule } from './modules/storage/storage.module.ts';
import { TelegramModule } from './modules/telegram/telegram.module.ts';

@Module({
  imports: [DatabaseModule, AuthModule, NodesModule, StorageModule, BackupsModule, ExecutionModule, MonitoringModule, TelegramModule, PanelBackupModule],
  controllers: [HealthController],
})
export class AppModule {}
