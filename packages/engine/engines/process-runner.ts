import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

export const toolEnv = { PATH: process.env.PATH, HOME: process.env.HOME, SystemRoot: process.env.SystemRoot, LC_ALL: 'C.UTF-8' };
export const backupTimeout = 6 * 60 * 60 * 1000;

export async function runTool(tool: string, args: string[], options: {
  env?: NodeJS.ProcessEnv; secret?: string; timeout?: number; gzipFile?: string;
} = {}) {
  const { env = toolEnv, secret = '', timeout = 30_000, gzipFile } = options;
  const child = spawn(tool, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeout);
  if (!gzipFile) child.stdout.on('data', (chunk: Buffer) => { if (stdout.length < 4096) stdout += chunk.toString(); });
  child.stderr.on('data', (chunk: Buffer) => { if (stderr.length < 4096) stderr += chunk.toString(); });
  const exit = new Promise<string>((resolve, reject) => {
    child.on('error', (error) => reject(new Error(`Не удалось запустить ${tool}: ${(error as NodeJS.ErrnoException).code ?? error.name}`)));
    child.on('close', (code) => {
      if (timedOut) return reject(new Error(`Истёк тайм-аут ${tool}`));
      if (code === 0) return resolve(stdout.trim());
      const detail = (secret ? stderr.replaceAll(secret, '[скрыто]') : stderr).trim();
      reject(new Error(detail || `${tool} завершился с кодом ${code}`));
    });
  });
  const stream = gzipFile ? pipeline(child.stdout, createGzip(), createWriteStream(gzipFile, { flags: 'wx', mode: 0o600 })) : undefined;
  try { const [result] = await Promise.all([exit, stream]); return result; }
  catch (error) { child.kill('SIGKILL'); await Promise.allSettled([exit, stream]); throw error; }
  finally { clearTimeout(timer); }
}
