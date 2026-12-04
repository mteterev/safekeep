import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { PanelBackupController } from './panel-backup.controller.ts';
import { PanelBackupService } from './panel-backup.service.ts';

@Module({ imports: [AuthModule], controllers: [PanelBackupController], providers: [PanelBackupService] })
export class PanelBackupModule {}
