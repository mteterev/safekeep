import { Module } from '@nestjs/common';
import { ArchivesModule } from '../archives/archives.module.ts';
import { BackupsModule } from '../backups/backups.module.ts';
import { RuntimeModule } from '../runtime/runtime.module.ts';
import { StorageModule } from '../storage/storage.module.ts';
import { CommandRouter } from './command-router.ts';
import { CommandsGateway } from './commands.gateway.ts';
import { OperationsService } from './operations.service.ts';
import { ReceiptStore } from './receipt.store.ts';

@Module({
  imports: [RuntimeModule, ArchivesModule, BackupsModule, StorageModule],
  providers: [CommandsGateway, CommandRouter, OperationsService, ReceiptStore],
})
export class CommandsModule {}
