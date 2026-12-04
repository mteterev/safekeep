import { S3Client, GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import tar from 'tar-stream';
import { parseProfile, type S3Profile } from '../s3-profile.ts';
export type { S3Profile } from '../s3-profile.ts';

export type S3Source = { engine: 's3'; profile: S3Profile };

export function parseS3Source(value: unknown): S3Source {
  const profile = value as Partial<S3Profile> | null;
  if (typeof profile?.prefix !== 'string' || Buffer.byteLength(profile.prefix) > 1024 || /[\x00-\x1f\x7f]/.test(profile.prefix)) {
    throw new Error('Проверьте префикс источника S3');
  }
  return { engine: 's3', profile: { ...parseProfile({ ...profile, prefix: '' }), prefix: profile.prefix } };
}

function client(profile: S3Profile) {
  return new S3Client({
    endpoint: profile.endpoint, region: profile.region, forcePathStyle: profile.pathStyle, maxAttempts: 3,
    credentials: { accessKeyId: profile.accessKey, secretAccessKey: profile.secretKey },
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
    requestHandler: { connectionTimeout: 5000, socketTimeout: 120_000 },
  });
}

function readError(error: unknown) {
  const value = error as { name?: string; code?: string; $metadata?: { httpStatusCode?: number } } | null;
  const code = [value?.code, value?.name].find((item) => typeof item === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(item));
  return value?.$metadata?.httpStatusCode ? `${code ?? 'S3Error'} (HTTP ${value.$metadata.httpStatusCode})` : code ?? 'S3Error';
}

function objectKey(key: string | undefined, encoding: string | undefined) {
  if (key === undefined) throw new Error('S3 вернул объект без ключа');
  return encoding === 'url' ? decodeURIComponent(key.replaceAll('+', '%20')) : key;
}

export async function checkS3Source({ profile }: S3Source) {
  const s3 = client(profile);
  const signal = AbortSignal.timeout(15_000);
  try {
    const page = await s3.send(new ListObjectsV2Command({
      Bucket: profile.bucket, Prefix: profile.prefix, MaxKeys: 1, EncodingType: 'url',
    }), { abortSignal: signal });
    const first = page.Contents?.[0];
    if (first) {
      const result = await s3.send(new GetObjectCommand({
        Bucket: profile.bucket, Key: objectKey(first.Key, page.EncodingType), Range: first.Size ? 'bytes=0-0' : undefined,
      }), { abortSignal: signal });
      (result.Body as Readable | undefined)?.destroy();
    }
  } catch (error) {
    throw new Error(`Не удалось прочитать источник S3: ${readError(error)}`);
  } finally { s3.destroy(); }
}

function addFile(pack: tar.Pack, name: string, file: string, size: number) {
  return pipeline(createReadStream(file), pack.entry({ name, size, mode: 0o600 }));
}

export async function dumpS3Source({ profile }: S3Source, staging: string, destination: string) {
  const pack = tar.pack();
  const written = pipeline(pack, createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
  void written.catch(() => {});
  const s3 = client(profile);
  const deadline = AbortSignal.timeout(6 * 60 * 60 * 1000);
  const indexPath = join(staging, 'objects.ndjson');
  const objectPath = join(staging, 'object.tmp');
  let saved = 0;
  let failed = 0;
  let listed = 0;
  let token: string | undefined;
  try {
    const index = await open(indexPath, 'wx', 0o600);
    try {
      await index.writeFile(JSON.stringify({ format: 'safekeep-s3-v1', bucket: profile.bucket, prefix: profile.prefix }) + '\n');
      do {
        const page = await s3.send(new ListObjectsV2Command({
          Bucket: profile.bucket, Prefix: profile.prefix, EncodingType: 'url', ContinuationToken: token,
        }), { abortSignal: AbortSignal.any([deadline, AbortSignal.timeout(30_000)]) }).catch((error) => {
          throw new Error(`Не удалось перечислить объекты S3: ${readError(error)}`);
        });
        for (const item of page.Contents ?? []) {
          deadline.throwIfAborted();
          const key = objectKey(item.Key, page.EncodingType);
          const member = `objects/${++listed}`;
          const hash = createHash('sha256');
          try {
            let metadata;
            try {
              const object = await s3.send(new GetObjectCommand({
                Bucket: profile.bucket, Key: key, IfMatch: item.ETag,
              }), { abortSignal: deadline });
              if (!object.Body) throw new Error('EmptyObjectResponse');
              await pipeline(object.Body as Readable, new Transform({
                transform(chunk: Buffer, _encoding, done) { hash.update(chunk); done(null, chunk); },
              }), createWriteStream(objectPath, { flags: 'wx', mode: 0o600 }), { signal: deadline });
              const size = (await stat(objectPath)).size;
              if (object.ContentLength !== undefined && size !== object.ContentLength) throw new Error('IncompleteObject');
              metadata = { member, key, size, sha256: hash.digest('hex'), etag: object.ETag, versionId: object.VersionId,
                lastModified: object.LastModified?.toISOString(), contentType: object.ContentType,
                contentEncoding: object.ContentEncoding, contentLanguage: object.ContentLanguage,
                contentDisposition: object.ContentDisposition, cacheControl: object.CacheControl,
                expires: object.Expires?.toISOString(), metadata: object.Metadata };
            } catch (error) {
              deadline.throwIfAborted();
              if (typeof (error as NodeJS.ErrnoException).path === 'string') throw error;
              failed++;
              await index.writeFile(JSON.stringify({ key, error: readError(error) }) + '\n');
              continue;
            }
            await addFile(pack, member, objectPath, metadata.size);
            await index.writeFile(JSON.stringify(metadata) + '\n');
            saved++;
          } finally { await rm(objectPath, { force: true }); }
        }
        if (!page.IsTruncated) break;
        if (!page.NextContinuationToken || page.NextContinuationToken === token) throw new Error('S3 вернул некорректную страницу списка');
        token = page.NextContinuationToken;
      } while (token);
    } finally { await index.close(); }
    await addFile(pack, 'objects.ndjson', indexPath, (await stat(indexPath)).size);
    pack.finalize();
    await written;
    return { details: { bucket: profile.bucket, prefix: profile.prefix, objects: saved, failedObjects: failed, partial: failed > 0,
      warnings: failed ? [`Частичный архив S3. Не скопировано объектов: ${failed}. Подробности в objects.ndjson.`] : [] } };
  } finally {
    pack.destroy();
    await written.catch(() => {});
    s3.destroy();
    await rm(indexPath, { force: true });
  }
}
