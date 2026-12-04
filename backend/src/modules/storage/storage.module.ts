import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { ExecutionTargetsModule } from '../execution-targets/execution-targets.module.ts';
import { ResourceDeletionModule } from '../resource-deletion/resource-deletion.module.ts';
import { StorageController } from './storage.controller.ts';
import { StorageRepository } from './storage.repository.ts';
import { StorageService } from './storage.service.ts';

@Module({ imports: [AuthModule, ExecutionTargetsModule, ResourceDeletionModule], controllers: [StorageController], providers: [StorageRepository, StorageService], exports: [StorageService] })
export class StorageModule {}
