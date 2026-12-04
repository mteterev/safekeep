import { Module } from '@nestjs/common';
import { DirectBackupModule } from '../direct-backup/direct-backup.module.ts';
import { NodesModule } from '../nodes/nodes.module.ts';
import { ExecutionTargets } from './execution-targets.service.ts';

@Module({ imports: [DirectBackupModule, NodesModule], providers: [ExecutionTargets], exports: [ExecutionTargets] })
export class ExecutionTargetsModule {}
