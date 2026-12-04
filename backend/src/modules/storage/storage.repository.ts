import { Injectable } from '@nestjs/common';
import type { Storage } from '#prisma-client';
import { PrismaService } from '../../database/prisma.service.ts';

@Injectable()
export class StorageRepository {
  constructor(private readonly db: PrismaService) {}
  list() { return this.db.storage.findMany({ orderBy: [{ name: 'asc' }, { id: 'asc' }] }); }
  find(id: string) { return this.db.storage.findUnique({ where: { id } }); }
  create(data: Storage) { return this.db.storage.create({ data }); }
  update(id: string, data: Pick<Storage, 'name' | 'profile'>) { return this.db.storage.update({ where: { id }, data }); }

  liveIds() {
    return this.db.$queryRaw<{ id: string }[]>`
      SELECT DISTINCT c.storage_id AS id FROM cloud_catalog c
      WHERE c.expired_at IS NULL AND (c.uploaded_at IS NOT NULL OR EXISTS (
        SELECT 1 FROM execution u WHERE u.run_id = c.run_id AND u.storage_id = c.storage_id AND u.kind = 'upload'
        AND u.state IN ('pending', 'sending', 'running', 'succeeded', 'failed', 'interrupted')))`;
  }
}
