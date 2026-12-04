import { Injectable } from '@nestjs/common';
import { Prisma } from '#prisma-client';
import { PrismaService } from '../../database/prisma.service.ts';
import type { NodeInfo } from './node.types.ts';

@Injectable()
export class NodesRepository {
  constructor(private readonly db: PrismaService) {}

  list() { return this.db.node.findMany({ orderBy: [{ name: 'asc' }, { id: 'asc' }] }); }
  find(id: string) { return this.db.node.findUnique({ where: { id } }); }
  registeredIds() { return this.db.node.findMany({ where: { remoteId: { not: null } }, select: { id: true } }); }

  async create(data: Prisma.NodeCreateInput) {
    try { return await this.db.node.create({ data }); }
    catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return null;
      throw error;
    }
  }

  async update(id: string, data: Pick<Prisma.NodeCreateInput, 'name' | 'host' | 'port' | 'scheme'>, addressChanged: boolean) {
    try { return await this.db.node.update({ where: { id }, data: { ...data, ...(addressChanged && { lastError: null }) } }); }
    catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return null;
      throw error;
    }
  }

  rememberInfo(id: string, info: NodeInfo) {
    return this.db.node.update({ where: { id }, data: { remoteId: info.nodeId, lastInfo: info, lastSeen: new Date(), lastError: null } });
  }

  rememberError(id: string, lastError: string) { return this.db.node.update({ where: { id }, data: { lastError } }); }
}
