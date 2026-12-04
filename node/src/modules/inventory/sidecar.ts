import { once } from 'node:events';
import { rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { runDockerCustom } from './docker-exec.ts';
import { execDumpPath, execDumpTimeout, execTrailer, parseCustomExecSource } from './exec-source.ts';
import { json, readSocketJson, streamJson } from './unix-http.ts';

type DockerContainer = {
  Id: string;
  Names?: string[];
  Image: string;
  State?: string;
  Ports?: { PrivatePort: number; Type: string }[];
  Labels?: Record<string, string>;
  NetworkSettings?: { Networks?: Record<string, unknown> };
};

const inventorySocket = '/run/safekeep/inventory.sock';
const dockerSocket = '/var/run/docker.sock';

function endDump(response: ServerResponse, result: { ok: boolean; error?: string }) {
  response.addTrailers({ [execTrailer]: Buffer.from(JSON.stringify(result)).toString('base64url') });
  response.end();
}

async function dockerExec(request: IncomingMessage, response: ServerResponse) {
  const body = await streamJson(request, 32 * 1024).catch(() => null);
  const source = parseCustomExecSource(body);
  if (response.destroyed) return;
  if (!source) return json(response, 400, { ok: false, error: 'Проверьте команду Docker Exec' });

  const disconnected = new AbortController();
  response.once('close', () => {
    if (!response.writableFinished) disconnected.abort();
  });
  const deadline = AbortSignal.timeout(execDumpTimeout);
  const signal = AbortSignal.any([disconnected.signal, deadline]);
  const write = async (chunk: Buffer) => {
    signal.throwIfAborted();
    if (!response.headersSent) response.writeHead(200, {
      'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', Trailer: execTrailer,
    });
    if (!response.write(chunk)) await once(response, 'drain', { signal });
  };

  try {
    await runDockerCustom(dockerSocket, source, signal, write);
    if (response.destroyed) return;
    if (response.headersSent) return endDump(response, { ok: true });
    json(response, 422, { ok: false, error: 'Команда вернула пустой архив' });
  } catch (cause) {
    if (response.destroyed) return;
    const error = deadline.aborted ? 'Истекло время выполнения Docker Exec' :
      cause instanceof Error ? cause.message.slice(0, 4096) : 'Ошибка Docker Exec';
    if (response.headersSent) return endDump(response, { ok: false, error });
    json(response, 422, { ok: false, error });
  }
}

const server = createServer({ requestTimeout: 8000 }, async (request, response) => {
  if (request.method === 'POST' && request.url === execDumpPath) {
    await dockerExec(request, response);
    return;
  }
  if (request.method !== 'GET' || request.url !== '/containers') {
    json(response, 404, { error: 'not_found' });
    return;
  }

  try {
    const result = await readSocketJson(dockerSocket, '/containers/json?all=true');
    if (!Array.isArray(result)) throw new Error('Expected a list of containers');

    const containers = (result as DockerContainer[]).map((item) => ({
      id: item.Id,
      name: item.Names?.[0]?.replace(/^\//, '') ?? item.Id.slice(0, 12),
      image: item.Image,
      state: item.State ?? 'unknown',
      service: item.Labels?.['com.docker.compose.service'] ?? null,
      project: item.Labels?.['com.docker.compose.project'] ?? null,
      customExec: item.Labels?.['safekeep.custom-exec'] === 'true',
      ports: [...new Set((item.Ports ?? []).filter(({ Type, PrivatePort }) => Type === 'tcp' && Number.isInteger(PrivatePort) && PrivatePort > 0 && PrivatePort <= 65535)
        .map(({ PrivatePort }) => PrivatePort))].sort((a, b) => a - b),
      networks: Object.keys(item.NetworkSettings?.Networks ?? {}).sort(),
    }));
    json(response, 200, { containers });
  } catch {
    json(response, 503, { error: 'docker_inventory_unavailable' });
  }
});

process.umask(0o077);
rmSync(inventorySocket, { force: true });
server.listen(inventorySocket);
