import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { jsonObject } from '../../common/http.ts';
import { SessionGuard } from '../auth/session.guard.ts';
import { ResourceDeletionRepository } from '../resource-deletion/resource-deletion.repository.ts';
import { NodeConnections } from './node-connections.ts';
import { NodesService } from './nodes.service.ts';

@Controller('api/nodes')
@UseGuards(SessionGuard)
export class NodesController {
  constructor(private readonly nodes: NodesService, private readonly deletion: ResourceDeletionRepository, private readonly connections: NodeConnections) {}

  @Get()
  async list() { return { nodes: await this.nodes.list() }; }

  @Post()
  async add(@Req() request: Request, @Body() raw: unknown) { return { node: await this.nodes.create(jsonObject(request, raw)) }; }

  @Patch(':id')
  async update(@Param('id') id: string, @Req() request: Request, @Body() raw: unknown) {
    return { node: await this.nodes.update(id, jsonObject(request, raw)) };
  }

  @Delete(':id')
  @HttpCode(200)
  async remove(@Param('id') id: string) {
    const result = await this.deletion.node(id);
    this.connections.remove(id);
    return result;
  }

  @Get(':id/install')
  install(@Param('id') id: string) { return this.nodes.install(id); }

  @Post(':id/check')
  @HttpCode(200)
  check(@Param('id') id: string, @Req() request: Request, @Body() raw: unknown) {
    jsonObject(request, raw);
    return this.nodes.check(id);
  }
}
