import { Module } from '@nestjs/common';
import { ResourceDeletionRepository } from './resource-deletion.repository.ts';

@Module({ providers: [ResourceDeletionRepository], exports: [ResourceDeletionRepository] })
export class ResourceDeletionModule {}
