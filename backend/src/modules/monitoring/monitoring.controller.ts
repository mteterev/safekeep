import { Body, Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { jsonObject } from '../../common/http.ts';
import { SessionGuard } from '../auth/session.guard.ts';
import type { ThresholdTarget } from './monitoring.repository.ts';
import { MonitoringService } from './monitoring.service.ts';

@Controller('api/monitoring')
@UseGuards(SessionGuard)
export class MonitoringController {
  constructor(private readonly monitoring: MonitoringService) {}

  @Get(':kind/:id')
  status(@Param('kind') kind: ThresholdTarget, @Param('id') id: string) { return this.monitoring.settings(kind, id); }

  @Post(':kind/:id')
  @HttpCode(200)
  update(@Param('kind') kind: ThresholdTarget, @Param('id') id: string, @Req() request: Request, @Body() raw: unknown) {
    return this.monitoring.save(kind, id, jsonObject(request, raw));
  }
}
