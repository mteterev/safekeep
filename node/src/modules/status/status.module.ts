import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.ts';
import { RuntimeModule } from '../runtime/runtime.module.ts';
import { HealthController, StatusController } from './status.controller.ts';

@Module({ imports: [RuntimeModule, InventoryModule], controllers: [HealthController, StatusController] })
export class StatusModule {}
