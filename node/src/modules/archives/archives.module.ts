import { Module } from '@nestjs/common';
import { RuntimeModule } from '../runtime/runtime.module.ts';
import { LocalArchives } from './local-archives.service.ts';
import { LocalDownloadController } from './local-download.controller.ts';

@Module({ imports: [RuntimeModule], controllers: [LocalDownloadController], providers: [LocalArchives], exports: [LocalArchives] })
export class ArchivesModule {}
