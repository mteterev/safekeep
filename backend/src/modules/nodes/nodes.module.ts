import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { ResourceDeletionModule } from '../resource-deletion/resource-deletion.module.ts';
import { NodeConnections } from './node-connections.ts';
import { NodesController } from './nodes.controller.ts';
import { NodesRepository } from './nodes.repository.ts';
import { NodesService } from './nodes.service.ts';

@Module({ imports: [AuthModule, ResourceDeletionModule], controllers: [NodesController], providers: [NodeConnections, NodesRepository, NodesService], exports: [NodesService, NodeConnections] })
export class NodesModule {}
