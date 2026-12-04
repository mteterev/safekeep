import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.ts';
import { SshController } from './ssh.controller.ts';
import { SshConnections } from './ssh.service.ts';

@Module({ imports: [AuthModule], controllers: [SshController], providers: [SshConnections], exports: [SshConnections] })
export class SshModule {}
