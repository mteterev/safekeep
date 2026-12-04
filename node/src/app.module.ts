import { Module } from '@nestjs/common';
import { CommandsModule } from './modules/commands/commands.module.ts';
import { StatusModule } from './modules/status/status.module.ts';

@Module({ imports: [StatusModule, CommandsModule] })
export class AppModule {}
