import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { authority, type SqlSource } from '../source.ts';
import { backupTimeout, runTool, toolEnv } from './process-runner.ts';

async function withConnection<T>(source: SqlSource, directory: string, action: (url: string, env: NodeJS.ProcessEnv) => Promise<T>) {
  const passwordFile = join(directory, '.pgpass');
  const fields = [source.host, String(source.port), source.database, source.user, source.password];
  const pgpass = fields.map((value) => value.replace(/[:\\]/g, '\\$&')).join(':');
  const url = new URL(`postgresql://${authority(source.host)}:${source.port}/${encodeURIComponent(source.database)}`);
  url.searchParams.set('user', source.user);
  url.searchParams.set('sslmode', source.ssl);
  url.searchParams.set('connect_timeout', '10');
  await writeFile(passwordFile, `${pgpass}\n`, { mode: 0o600, flag: 'wx' });
  try { return await action(url.href, { ...toolEnv, PGPASSFILE: passwordFile }); }
  finally { await rm(passwordFile, { force: true }); }
}

async function serverInfo(url: string, env: NodeJS.ProcessEnv, secret: string) {
  const server = await runTool('psql', ['-XAtw', '-d', url, '-c', "SELECT current_setting('server_version_num'), pg_is_in_recovery()"], { env, secret });
  const [version, recovery] = server.split('|');
  const serverVersionNumber = Number(version);
  if (!Number.isInteger(serverVersionNumber) || serverVersionNumber < 160000 || serverVersionNumber >= 170000) {
    throw new Error('Для PostgreSQL поддерживается версия 16');
  }
  return { serverVersionNumber, standby: recovery === 't' };
}

export async function checkPostgres(source: SqlSource, directory: string) {
  await withConnection(source, directory, (url, env) => serverInfo(url, env, source.password));
}

export async function dumpPostgres(source: SqlSource, directory: string, destination: string) {
  const details = await withConnection(source, directory, async (url, env) => {
    const info = await serverInfo(url, env, source.password);
    await runTool('pg_dump', ['-w', '-Fc', '-f', destination, '-d', url], { env, secret: source.password, timeout: backupTimeout });
    return info;
  });
  await runTool('pg_restore', ['--list', destination], { timeout: 60_000 });
  return details;
}
