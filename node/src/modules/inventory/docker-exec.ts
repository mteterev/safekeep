import type { IncomingMessage } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { socketRequest, streamJson } from './unix-http.ts';
import type { CustomExecSource } from './exec-source.ts';

const dockerId = /^[a-f0-9]{64}$/;
const outputLimit = 8192;
type Container = { Id?: string; Names?: string[]; State?: string; Labels?: Record<string, string> };
type Output = (chunk: Buffer) => Promise<void>;

async function dockerRequest(socket: string, path: string, status: number, signal: AbortSignal, body?: object) {
  const response = await socketRequest(socket, path, { body, signal });
  if (response.statusCode === status) return response;
  response.resume();
  if (response.statusCode === 404 || response.statusCode === 409) throw new Error('Docker-контейнер не найден или не запущен');
  throw new Error(`Docker API вернул HTTP ${response.statusCode ?? 'без статуса'}`);
}

const shortRequest = (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(5000)]);

async function containerId(socket: string, reference: string, signal: AbortSignal) {
  const response = await dockerRequest(socket, '/containers/json', 200, shortRequest(signal));
  const containers = await streamJson(response);
  if (!Array.isArray(containers)) throw new Error('Docker API вернул некорректный список контейнеров');
  const matches = (containers as Container[]).filter((item) => item.State === 'running' && item.Id && dockerId.test(item.Id) &&
    (item.Id === reference || item.Names?.includes('/' + reference) || (/^[a-f0-9]{12,63}$/.test(reference) && item.Id.startsWith(reference))));
  if (matches.length !== 1 || !matches[0].Id) throw new Error('Выберите запущенный Docker-контейнер по имени или полному ID');
  if (matches[0].Labels?.['safekeep.custom-exec'] !== 'true') {
    throw new Error('Для своей команды добавьте контейнеру метку safekeep.custom-exec=true');
  }
  return matches[0].Id;
}

async function readExecStream(response: IncomingMessage, write: Output) {
  const header = Buffer.alloc(8);
  const diagnostics: Buffer[] = [];
  let headerBytes = 0;
  let remaining = 0;
  let diagnosticBytes = 0;
  let channel = 0;
  let daemonError = false;
  for await (const chunk of response as AsyncIterable<Buffer>) {
    let offset = 0;
    while (offset < chunk.length) {
      if (remaining === 0) {
        const bytes = Math.min(header.length - headerBytes, chunk.length - offset);
        chunk.copy(header, headerBytes, offset, offset + bytes);
        headerBytes += bytes;
        offset += bytes;
        if (headerBytes < header.length) break;
        channel = header[0];
        if (![1, 2, 3].includes(channel) || header[1] || header[2] || header[3]) throw new Error('Некорректный поток Docker Exec');
        daemonError ||= channel === 3;
        remaining = header.readUInt32BE(4);
        headerBytes = 0;
        if (!remaining) continue;
      }
      const bytes = Math.min(remaining, chunk.length - offset);
      if (channel === 1 && bytes) await write(chunk.subarray(offset, offset + bytes));
      else if (diagnosticBytes < outputLimit) {
        const part = chunk.subarray(offset, offset + Math.min(bytes, outputLimit - diagnosticBytes));
        diagnostics.push(part);
        diagnosticBytes += part.length;
      }
      remaining -= bytes;
      offset += bytes;
    }
  }
  if (headerBytes || remaining || !response.complete) throw new Error('Поток Docker Exec прерван');
  return { diagnostic: Buffer.concat(diagnostics).toString('utf8'), daemonError };
}

async function exitCode(socket: string, id: string, signal: AbortSignal) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const response = await dockerRequest(socket, `/exec/${id}/json`, 200, shortRequest(signal));
    const status = await streamJson(response, 64 * 1024) as { Running?: boolean; ExitCode?: number } | null;
    if (status?.Running === false && Number.isInteger(status.ExitCode)) return status.ExitCode;
    await wait(100, undefined, { signal });
  }
  throw new Error('Не удалось получить результат Docker Exec');
}

async function runExec(socket: string, id: string, command: string[], signal: AbortSignal, write: Output) {
  const created = await dockerRequest(socket, `/containers/${id}/exec`, 201, shortRequest(signal), {
    AttachStdout: true, AttachStderr: true, AttachStdin: false, Tty: false, Privileged: false, Cmd: command,
  });
  const result = await streamJson(created, 64 * 1024) as { Id?: string } | null;
  if (typeof result?.Id !== 'string' || !dockerId.test(result.Id)) throw new Error('Docker API не вернул ID операции');
  const stream = await dockerRequest(socket, `/exec/${result.Id}/start`, 200, signal, { Detach: false, Tty: false });
  const { daemonError } = await readExecStream(stream, write);
  const code = await exitCode(socket, result.Id, signal);
  if (code !== 0 || daemonError) throw new Error(`Команда Docker Exec завершилась с кодом ${code ?? 'неизвестно'}`);
}

export async function runDockerCustom(socket: string, source: CustomExecSource, signal: AbortSignal, write: Output) {
  const id = await containerId(socket, source.container, signal);
  await runExec(socket, id, ['sh', '-c', source.command], signal, write);
}
