import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { backupTimeout } from './process-runner.ts';
import { authority, type ChromaSource } from '../source.ts';
import { chromaApi, collectionCount, segment } from './vector-http.ts';

type ChromaCollection = { id: string; metadata?: object | null; configuration_json?: { hnsw?: object | null; spann?: object | null } };
type ChromaBatch = { ids: string[]; embeddings: number[][]; documents?: (string | null)[] | null;
  metadatas?: (object | null)[] | null; uris?: (string | null)[] | null };

const baseUrl = (source: ChromaSource) => `${source.ssl === 'require' ? 'https' : 'http'}://${authority(source.host)}:${source.port}`;

export async function checkChroma(source: ChromaSource) {
  const { http, path } = chromaApi(baseUrl(source), source.tenant, source.database, source.apiKey, AbortSignal.timeout(15_000));
  const collection = await http.json<ChromaCollection>(`${path}/${segment(source.collection)}`);
  if (typeof collection.id !== 'string' || !collection.id) throw new Error('Chroma вернула коллекцию без идентификатора');
}

export async function dumpChroma(source: ChromaSource, _directory: string, destination: string) {
  const { http, path } = chromaApi(baseUrl(source), source.tenant, source.database, source.apiKey, AbortSignal.timeout(backupTimeout));
  const collection = await http.json<ChromaCollection>(`${path}/${segment(source.collection)}`);
  if (typeof collection.id !== 'string' || !collection.id) throw new Error('Chroma вернула коллекцию без идентификатора');
  const records = `${path}/${segment(collection.id)}`;
  const count = await collectionCount(http, records);
  const config = collection.configuration_json;
  const configuration = { ...(config?.hnsw ? { hnsw: config.hnsw } : {}), ...(config?.spann ? { spann: config.spann } : {}) };

  async function* lines() {
    yield JSON.stringify({ format: 'safekeep-chroma-v1', name: source.collection, count, metadata: collection.metadata ?? null, configuration }) + '\n';
    for (let offset = 0; offset < count;) {
      const limit = Math.min(128, count - offset);
      const batch = await http.json<ChromaBatch>(`${records}/get`, { include: ['embeddings', 'documents', 'metadatas', 'uris'], limit, offset });
      const size = batch.ids?.length;
      if (!Number.isInteger(size) || size <= 0 || size > limit || batch.embeddings?.length !== size ||
          [batch.documents, batch.metadatas, batch.uris].some((values) => values != null && values.length !== size) ||
          !batch.ids.every((id) => typeof id === 'string') || !batch.embeddings.every(Array.isArray)) {
        throw new Error('Chroma вернула неполную страницу записей');
      }
      yield JSON.stringify({ ids: batch.ids, embeddings: batch.embeddings, documents: batch.documents,
        metadatas: batch.metadatas, uris: batch.uris }) + '\n';
      offset += size;
    }
    if (await collectionCount(http, records) !== count) throw new Error('Количество записей Chroma изменилось во время копирования');
  }

  await pipeline(Readable.from(lines()), createGzip(), createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
  return { tenant: source.tenant, database: source.database, collection: source.collection, records: count };
}
