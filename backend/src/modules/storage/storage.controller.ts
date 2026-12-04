import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { jsonObject } from '../../common/http.ts';
import { SessionGuard } from '../auth/session.guard.ts';
import { deletionMode, ResourceDeletionRepository } from '../resource-deletion/resource-deletion.repository.ts';
import { StorageService } from './storage.service.ts';

@Controller('api/storages')
@UseGuards(SessionGuard)
export class StorageController {
  constructor(private readonly storage: StorageService, private readonly deletion: ResourceDeletionRepository) {}

  @Get()
  async list() { return { storages: await this.storage.list() }; }

  @Post()
  async create(@Req() request: Request, @Body() raw: unknown) { return { storage: await this.storage.create(jsonObject(request, raw)) }; }

  @Patch(':id')
  async update(@Param('id') id: string, @Req() request: Request, @Body() raw: unknown) {
    return { storage: await this.storage.update(id, jsonObject(request, raw)) };
  }

  @Delete(':id')
  @HttpCode(202)
  remove(@Param('id') id: string, @Req() request: Request, @Body() raw: unknown) {
    return this.deletion.storage(id, deletionMode(jsonObject(request, raw).mode));
  }

  @Post(':id/check')
  @HttpCode(200)
  check(@Param('id') id: string, @Req() request: Request, @Body() raw: unknown) {
    jsonObject(request, raw);
    return this.storage.check(id);
  }

  @Post(':id/usage')
  @HttpCode(200)
  usage(@Param('id') id: string, @Req() request: Request, @Body() raw: unknown) {
    jsonObject(request, raw);
    return this.storage.usage(id);
  }
}
