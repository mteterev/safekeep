import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type SqlSource } from '../source.ts';
import { backupTimeout, runTool } from './process-runner.ts';

function sqlOption(value: string) { return `"${value.replace(/["\\]/g, '\\$&')}"`; }

async function withSqlConfig<T>(source: SqlSource, directory: string, action: (args: string[]) => Promise<T>) {
  const settings = join(directory, 'mysql.cnf');
  await writeFile(settings, `[client]\nuser=${sqlOption(source.user)}\npassword=${sqlOption(source.password)}\n`, { flag: 'wx', mode: 0o600 });
  const tls = source.engine === 'mysql' ?
    (source.ssl === 'require' ? ['--ssl-mode=REQUIRED'] : ['--ssl-mode=DISABLED', '--get-server-public-key']) :
    (source.ssl === 'require' ? ['--ssl', '--ssl-verify-server-cert'] : ['--skip-ssl']);
  try { return await action([`--defaults-file=${settings}`, '--protocol=TCP', `--host=${source.host}`, `--port=${source.port}`, ...tls]); }
  finally { await rm(settings, { force: true }); }
}

export async function checkMySql(source: SqlSource, directory: string) {
  const client = source.engine === 'mysql' ? 'mysql' : 'mariadb';
  await withSqlConfig(source, directory, (args) => runTool(client,
    [...args, '--batch', '--skip-column-names', '--connect-timeout=10', '--execute=SELECT 1', '--', source.database], { secret: source.password, timeout: 15_000 }));
}

export async function dumpMySql(source: SqlSource, directory: string, destination: string) {
  const mysql = source.engine === 'mysql';
  const tool = mysql ? 'mysqldump' : 'mariadb-dump';
  await withSqlConfig(source, directory, (args) => runTool(tool, [...args,
      '--single-transaction', '--quick', '--no-tablespaces', '--hex-blob', '--routines', '--events',
      '--default-character-set=utf8mb4', ...(mysql ? ['--set-gtid-purged=OFF'] : []), '--', source.database],
    { secret: source.password, timeout: backupTimeout, gzipFile: destination }));
  return { client: await runTool(tool, ['--version']) };
}

