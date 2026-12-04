import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { jsonObject } from '../../common/http.ts';
import { SessionGuard } from '../auth/session.guard.ts';
import { SshConnections } from './ssh.service.ts';

@Controller('api/ssh-connections')
@UseGuards(SessionGuard)
export class SshController {
  constructor(private readonly connections: SshConnections) {}

  @Get()
  async list() { return { connections: await this.connections.list() }; }

  @Post()
  async create(@Req() req: Request, @Body() input: unknown) {
    return { connection: await this.connections.create(jsonObject(req, input)) };
  }

  @Patch(':id')
  async update(@Param('id') id: string, @Req() req: Request, @Body() input: unknown) {
    return { connection: await this.connections.update(id, jsonObject(req, input)) };
  }

  @Delete(':id')
  @HttpCode(200)
  remove(@Param('id') id: string) { return this.connections.remove(id); }
}
