import { defineConfig } from 'prisma/config';
import { mkdirSync } from 'node:fs';
import { databaseUrl, stateDirectory } from './src/database/location.ts';

mkdirSync(stateDirectory, { recursive: true });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: databaseUrl },
});
