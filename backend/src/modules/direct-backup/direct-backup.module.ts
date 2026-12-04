import { Module } from '@nestjs/common';
import { DirectBackupService } from './direct-backup.service.ts';
import { LocalArchives } from './local-archives.ts';
import { S3StorageService } from './s3-storage.ts';
import { SshModule } from '../ssh/ssh.module.ts';
import { NodesModule } from '../nodes/nodes.module.ts';

@Module({ imports: [SshModule, NodesModule], providers: [DirectBackupService, LocalArchives, S3StorageService], exports: [DirectBackupService, LocalArchives] })
export class DirectBackupModule {}
