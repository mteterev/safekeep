import { isIP } from 'node:net';
import { ApiError } from '../../common/http.ts';
import { decryptSecret } from '../../common/secrets.ts';
import type { Node } from '#prisma-client';
import type { NodeInfo } from './node.types.ts';

export async function requestNode(node: Node, path: string, body?: object, timeout = 7000) {
  const host = isIP(node.host) === 6 ? `[${node.host}]` : node.host;
  const authorization = `Bearer ${decryptSecret(node.secret, node.id)}`;
  let result;
  try {
    result = await fetch(`${node.scheme}://${host}:${node.port}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { authorization, 'Content-Type': 'application/json' } : { authorization },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeout), redirect: 'error',
    });
  } catch {
    throw new ApiError(502, 'Не удалось подключиться. Проверьте адрес, порт и выбранный протокол');
  }
  if (!result.ok) {
    const problem = await result.json().catch(() => null);
    if (result.status === 401) throw new ApiError(502, 'Нода отклонила секрет');
    if (problem?.error === 'local_archive_missing') throw new ApiError(409, 'Локальный архив недоступен');
    if (problem?.error === 'no_failed_uploads') throw new ApiError(409, 'Нет неудачных выгрузок для повтора');
    if (problem?.error === 'cloud_archive_missing') throw new ApiError(404, 'Облачная копия недоступна');
    throw new ApiError(502, `Нода вернула HTTP ${result.status}`);
  }

  try {
    return await result.json();
  } catch {
    throw new ApiError(502, 'Нода вернула некорректный ответ');
  }
}

export async function readInfo(node: Node): Promise<NodeInfo> {
  const info = await requestNode(node, '/v1/info');
  if (!info || info.protocolVersion !== 1) throw new ApiError(502, 'Несовместимая версия API ноды');
  const disk = info.disk;
  if (typeof info.nodeId !== 'string' || !/^[0-9a-f-]{36}$/.test(info.nodeId) || typeof info.version !== 'string' ||
    !disk || !Number.isSafeInteger(disk.totalBytes) || !Number.isSafeInteger(disk.availableBytes) ||
    disk.availableBytes < 0 || disk.availableBytes > disk.totalBytes || !Number.isFinite(Date.parse(disk.measuredAt))) {
    throw new ApiError(502, 'В ответе ноды отсутствует идентификатор, версия или данные о диске');
  }
  if (node.remoteId && node.remoteId !== info.nodeId) {
    throw new ApiError(409, 'По этому адресу ответила другая нода');
  }
  return {
    nodeId: info.nodeId, version: info.version, protocolVersion: info.protocolVersion,
    features: Array.isArray(info.features) ? info.features.filter((item: unknown) => typeof item === 'string') : [],
    disk: { totalBytes: disk.totalBytes, availableBytes: disk.availableBytes, measuredAt: disk.measuredAt },
  };
}

export async function openNodeArchive(node: Node, runId: string, file: string, headers: Headers, signal: AbortSignal, head: boolean) {
  const host = isIP(node.host) === 6 ? `[${node.host}]` : node.host;
  const authorization = `Bearer ${decryptSecret(node.secret, node.id)}`;
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), 10_000);
  headers.set('authorization', authorization);
  try {
    return await fetch(`${node.scheme}://${host}:${node.port}/v1/archives/${runId}/${encodeURIComponent(file)}`, {
      headers, method: head ? 'HEAD' : 'GET', signal: AbortSignal.any([signal, deadline.signal]), redirect: 'error',
    });
  } catch { throw new ApiError(502, 'Не удалось получить архив с ноды'); }
  finally { clearTimeout(timer); }
}
