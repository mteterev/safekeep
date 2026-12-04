import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { DirectBackupModule } from '../direct-backup/direct-backup.module.ts';
import { NodesModule } from '../nodes/nodes.module.ts';
import { ExecutionTargetsModule } from '../execution-targets/execution-targets.module.ts';
import { StorageModule } from '../storage/storage.module.ts';
import { ResourceDeletionModule } from '../resource-deletion/resource-deletion.module.ts';
import { ArchivesController } from './archives.controller.ts';
import { ArchivesRepository } from './archives.repository.ts';
import { ArchivesService } from './archives.service.ts';
import { RetentionRepository } from './retention/retention.repository.ts';
import { RetentionWorker } from './retention/retention.worker.ts';

@Module({
  imports: [AuthModule, DirectBackupModule, NodesModule, ExecutionTargetsModule, StorageModule, ResourceDeletionModule],
  controllers: [ArchivesController],
  providers: [ArchivesRepository, ArchivesService, RetentionRepository, RetentionWorker],
  exports: [ArchivesService, RetentionRepository],
})
export class ArchivesModule {}
