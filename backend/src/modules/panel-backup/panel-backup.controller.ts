import { Controller, Get, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { SessionGuard } from '../auth/session.guard.ts';
import { PanelBackupService } from './panel-backup.service.ts';

@Controller('api/panel-backup')
@UseGuards(SessionGuard)
export class PanelBackupController {
  constructor(private readonly backup: PanelBackupService) {}

  @Get()
  download(@Req() request: Request, @Res() response: Response) { return this.backup.download(request, response); }
}
