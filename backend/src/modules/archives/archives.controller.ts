import { Body, Controller, Get, HttpCode, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ApiError, jsonObject } from '../../common/http.ts';
import { SessionGuard } from '../auth/session.guard.ts';
import { ArchivesService } from './archives.service.ts';

@Controller('api/backup-jobs/:id')
@UseGuards(SessionGuard)
export class ArchivesController {
  constructor(private readonly archives: ArchivesService) {}

  @Post('storage/preview')
  @HttpCode(200)
  preview(@Param('id') id: string, @Req() request: Request, @Body() raw: unknown) { return this.archives.preview(id, jsonObject(request, raw)); }

  @Post('storage')
  @HttpCode(200)
  async save(@Param('id') id: string, @Req() request: Request, @Body() raw: unknown) {
    return { storage: await this.archives.save(id, jsonObject(request, raw)) };
  }

  @Post('runs/:runId/retry-uploads')
  @HttpCode(202)
  retry(@Param('id') id: string, @Param('runId') runId: string, @Req() request: Request, @Body() raw: unknown) {
    const { requestId, storageId } = jsonObject(request, raw);
    return this.archives.retry(id, runId, requestId, storageId);
  }

  @Post('runs/:runId/download')
  @HttpCode(200)
  download(@Param('id') id: string, @Param('runId') runId: string, @Req() request: Request, @Body() raw: unknown) {
    const { storageId, file } = jsonObject(request, raw);
    if (typeof storageId !== 'string' || typeof file !== 'string') throw new ApiError(400, 'Выберите объект архива');
    return this.archives.download(id, runId, storageId, file);
  }

  @Get('runs/:runId/local/:file')
  downloadLocal(@Param('id') id: string, @Param('runId') runId: string, @Param('file') file: string,
    @Req() request: Request, @Res() response: Response) {
    return this.archives.downloadLocal(id, runId, file, request, response);
  }
}
