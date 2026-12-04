import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { jsonObject } from '../../common/http.ts';
import { SessionGuard } from '../auth/session.guard.ts';
import { deletionMode, ResourceDeletionRepository } from '../resource-deletion/resource-deletion.repository.ts';
import { BackupsService } from './backups.service.ts';

@Controller('api/backup-jobs')
@UseGuards(SessionGuard)
export class BackupsController {
  constructor(private readonly backups: BackupsService, private readonly deletion: ResourceDeletionRepository) {}

  @Get()
  async list() { return { jobs: await this.backups.list() }; }

  @Post()
  async create(@Req() request: Request, @Body() raw: unknown) { return { job: await this.backups.create(jsonObject(request, raw)) }; }

  @Delete(':id')
  @HttpCode(202)
  remove(@Param('id') id: string, @Req() request: Request, @Body() raw: unknown) {
    return this.deletion.job(id, deletionMode(jsonObject(request, raw).mode));
  }

  @Post('check-source')
  @HttpCode(200)
  checkSource(@Req() request: Request, @Body() raw: unknown) { return this.backups.checkSource(jsonObject(request, raw)); }

  @Post('preview-schedule')
  @HttpCode(200)
  previewSchedule(@Req() request: Request, @Body() raw: unknown) { return this.backups.previewSchedule(jsonObject(request, raw)); }

  @Post(':id/schedule')
  @HttpCode(200)
  async schedule(@Param('id') id: string, @Req() request: Request, @Body() raw: unknown) {
    return { job: await this.backups.schedule(id, jsonObject(request, raw)) };
  }

  @Post(':id/name')
  @HttpCode(200)
  async rename(@Param('id') id: string, @Req() request: Request, @Body() raw: unknown) {
    return { job: await this.backups.rename(id, jsonObject(request, raw).name) };
  }

  @Post(':id/runs')
  @HttpCode(202)
  async run(@Param('id') id: string, @Req() request: Request, @Body() raw: unknown) {
    return { run: await this.backups.manual(id, jsonObject(request, raw).requestId) };
  }

  @Get(':id/runs')
  history(@Param('id') id: string) { return this.backups.history(id); }

}
