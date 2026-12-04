import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { NodesModule } from '../nodes/nodes.module.ts';
import { NotificationsModule } from '../notifications/notifications.module.ts';
import { StorageModule } from '../storage/storage.module.ts';
import { MonitoringController } from './monitoring.controller.ts';
import { MonitoringRepository } from './monitoring.repository.ts';
import { MonitoringService } from './monitoring.service.ts';

@Module({ imports: [AuthModule, NodesModule, NotificationsModule, StorageModule], controllers: [MonitoringController],
  providers: [MonitoringRepository, MonitoringService] })
export class MonitoringModule {}
