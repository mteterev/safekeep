import { Prisma } from '#prisma-client';

export const localExists = Prisma.sql`a.created_at IS NOT NULL AND a.local_deleted IS NULL`;
export const cloudExists = Prisma.sql`c.expired_at IS NULL AND (c.uploaded_at IS NOT NULL OR EXISTS (
  SELECT 1 FROM execution u WHERE u.run_id = c.run_id AND u.storage_id = c.storage_id AND u.kind = 'upload'
  AND u.state IN ('succeeded', 'failed', 'interrupted')))`;
