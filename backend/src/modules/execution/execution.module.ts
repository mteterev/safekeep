import { Module } from '@nestjs/common';
import { ArchivesModule } from '../archives/archives.module.ts';
import { ExecutionTargetsModule } from '../execution-targets/execution-targets.module.ts';
import { NodesModule } from '../nodes/nodes.module.ts';
import { NotificationsModule } from '../notifications/notifications.module.ts';
import { StorageModule } from '../storage/storage.module.ts';
import { ExecutionRepository } from './execution.repository.ts';
import { Executor } from './executor.service.ts';

@Module({
  imports: [ArchivesModule, ExecutionTargetsModule, NodesModule, StorageModule, NotificationsModule],
  providers: [ExecutionRepository, Executor],
})
export class ExecutionModule {}
