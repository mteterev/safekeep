import { Module } from '@nestjs/common';
import { ArchivesModule } from '../archives/archives.module.ts';
import { InventoryModule } from '../inventory/inventory.module.ts';
import { DatabaseBackups } from './database-backups.service.ts';

@Module({ imports: [ArchivesModule, InventoryModule], providers: [DatabaseBackups], exports: [DatabaseBackups] })
export class BackupsModule {}
