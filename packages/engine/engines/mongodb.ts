import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { authority, type MongoSource } from '../source.ts';
import { backupTimeout, runTool } from './process-runner.ts';

const mongoUri = (source: MongoSource) => `mongodb://${authority(source.host)}:${source.port}/`;

export async function dumpMongo(source: MongoSource, directory: string, destination: string) {
  const settings = join(directory, 'mongo.yml');
  const auth: string[] = [];
  if (source.user) {
    await writeFile(settings, JSON.stringify({ password: source.password }), { flag: 'wx', mode: 0o600 });
    auth.push(`--config=${settings}`, `--username=${source.user}`, `--authenticationDatabase=${source.authDatabase}`);
  }
  try {
    await runTool('mongodump', [...auth, `--uri=${mongoUri(source)}?directConnection=true`, `--db=${source.database}`,
      ...(source.ssl === 'require' ? ['--ssl'] : []), '--gzip', `--archive=${destination}`], { secret: source.password, timeout: backupTimeout });
  } finally { await rm(settings, { force: true }); }
  return { client: (await runTool('mongodump', ['--version'])).split('\n', 1)[0] };
}
