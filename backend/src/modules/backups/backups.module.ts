import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { NodesModule } from '../nodes/nodes.module.ts';
import { ArchivesModule } from '../archives/archives.module.ts';
import { DirectBackupModule } from '../direct-backup/direct-backup.module.ts';
import { ResourceDeletionModule } from '../resource-deletion/resource-deletion.module.ts';
import { BackupScheduler } from './scheduling/backup-scheduler.service.ts';
import { BackupsController } from './backups.controller.ts';
import { BackupsRepository } from './backups.repository.ts';
import { BackupsService } from './backups.service.ts';

@Module({
  imports: [AuthModule, NodesModule, ArchivesModule, DirectBackupModule, ResourceDeletionModule],
  controllers: [BackupsController],
  providers: [BackupScheduler, BackupsRepository, BackupsService],
  exports: [BackupsService],
})
export class BackupsModule {}
