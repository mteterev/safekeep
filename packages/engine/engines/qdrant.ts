import { createWriteStream } from 'node:fs';
import type { ReadableStream } from 'node:stream/web';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { backupTimeout } from './process-runner.ts';
import { authority, type QdrantSource } from '../source.ts';
import { segment, sourceHttp } from './vector-http.ts';

type QdrantReply<T> = { result: T };
type Snapshot = { name: string; size: number; checksum?: string | null };
const baseUrl = (source: QdrantSource) => `${source.ssl === 'require' ? 'https' : 'http'}://${authority(source.host)}:${source.port}`;

function qdrantAuth(source: QdrantSource): Record<string, string> { return source.apiKey ? { 'api-key': source.apiKey } : {}; }

async function requireStandaloneQdrant(http: ReturnType<typeof sourceHttp>) {
  const cluster = await http.json<QdrantReply<{ status: string }>>('/cluster');
  if (cluster.result?.status !== 'disabled') throw new Error('Выберите автономный Qdrant. Снимок одной ноды кластера не содержит все данные');
}

export async function checkQdrant(source: QdrantSource) {
  const http = sourceHttp(baseUrl(source), qdrantAuth(source), AbortSignal.timeout(15_000));
  await requireStandaloneQdrant(http);
  await http.json<QdrantReply<unknown>>(`/collections/${segment(source.collection)}`);
}

export async function dumpQdrant(source: QdrantSource, _directory: string, destination: string) {
  const auth = qdrantAuth(source);
  const http = sourceHttp(baseUrl(source), auth, AbortSignal.timeout(backupTimeout));
  await requireStandaloneQdrant(http);
  const collection = `/collections/${segment(source.collection)}/snapshots`;
  const { result: snapshot } = await http.json<QdrantReply<Snapshot>>(`${collection}?wait=true`, {});
  if (typeof snapshot?.name !== 'string' || !/^[A-Za-z0-9_.-]+\.snapshot$/.test(snapshot.name) ||
    !Number.isSafeInteger(snapshot.size) || snapshot.size <= 0) throw new Error('Qdrant вернул некорректный снимок');
  const path = `${collection}/${segment(snapshot.name)}`;
  const warnings: string[] = [];
  try {
    const response = await http.request(path);
    if (!response.body) throw new Error('Qdrant вернул пустой снимок');
    await pipeline(Readable.fromWeb(response.body as ReadableStream), createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
  } finally {
    try {
      const cleanup = sourceHttp(baseUrl(source), auth, AbortSignal.timeout(30_000));
      const result = await cleanup.request(`${path}?wait=true`, { method: 'DELETE' });
      await result.body?.cancel();
    } catch { warnings.push(`Не удалось удалить временный снимок Qdrant ${snapshot.name}`); }
  }
  return { details: { collection: source.collection, warnings }, expectedBytes: snapshot.size,
    expectedSha: /^[a-f0-9]{64}$/i.test(snapshot.checksum ?? '') ? snapshot.checksum?.toLowerCase() : undefined };
}

