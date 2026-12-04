import { Module } from '@nestjs/common';
import { RuntimeModule } from '../runtime/runtime.module.ts';
import { InventoryService } from './inventory.service.ts';

@Module({ imports: [RuntimeModule], providers: [InventoryService], exports: [InventoryService] })
export class InventoryModule {}
