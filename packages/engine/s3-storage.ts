import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
const isUuid = (value: string) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);
import { isArchiveFile, type Archive, type ArchiveFile } from './archive-format.ts';
import { contentDisposition, s3ObjectName } from './download-name.ts';

import type { S3Profile } from './engines/s3.ts';
type Target = { id: string; profile: S3Profile; s3Path?: unknown };

function client(profile: S3Profile, maxAttempts = 1) {
  return new S3Client({ endpoint: profile.endpoint, region: profile.region, forcePathStyle: profile.pathStyle, maxAttempts,
    credentials: { accessKeyId: profile.accessKey, secretAccessKey: profile.secretKey },
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
    requestHandler: { connectionTimeout: 5000, requestTimeout: 120_000, throwOnRequestTimeout: true },
  });
}

function key(profile: S3Profile, ...segments: string[]) { return [profile.prefix, 'safekeep', ...segments].filter(Boolean).join('/'); }
function archiveKey(target: Target, jobId: string, runId: string, file: string) {
  if (target.s3Path == null) return key(target.profile, jobId, runId, target.id, file);
  if (typeof target.s3Path !== 'string') throw new Error('InvalidS3ArchivePath');
  const [job, run, stem, extra] = target.s3Path.split('/');
  const name = job.slice(0, -jobId.length - 1);
  const timestamp = run?.slice(0, -runId.length - 1) ?? '';
  const stamp = stem?.slice(name.length + 1) ?? '';
  if (extra !== undefined || !job?.endsWith('-' + jobId) || !run?.endsWith('-' + runId) ||
      !/^[\p{L}\p{N}._-]{1,48}$/u.test(name) || !/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z$/.test(timestamp) ||
      (stem !== undefined && (!stem.startsWith(`${name}-`) || !/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}[+-]\d{4}$/.test(stamp)))) {
    throw new Error('InvalidS3ArchivePath');
  }
  return key(target.profile, job, run, s3ObjectName(target.s3Path, file));
}

const options = () => ({ abortSignal: AbortSignal.timeout(15_000) });

class S3UploadError extends Error {}

async function uploadRequest<T>(action: (request: ReturnType<typeof options>) => Promise<T>): Promise<T> {
  const first = options();
  try { return await action(first); }
  catch (error) {
    if (!first.abortSignal.aborted) throw error;
    return action(options());
  }
}

export function s3Error(error: unknown) {
  if (error instanceof S3UploadError) return error.message;
  if (error instanceof Error && ['ArchiveVerificationFailed', 'ManifestVerificationFailed', 'InvalidS3Listing', 'InvalidS3ArchivePath', 'S3ArchiveOwnerMismatch'].includes(error.message)) return error.message;
  const source = error as { name?: string; code?: string; $metadata?: { httpStatusCode?: number } } | null;
  const code = [source?.code, source?.name].find((part) => typeof part === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(part));
  const status = source?.$metadata?.httpStatusCode;
  return [code ?? 'S3Error', status && `HTTP ${status}`].filter(Boolean).join(' / ');
}

export class S3StorageService {
  async inspectS3(profile: S3Profile) {
    const s3 = client(profile);
    const Bucket = profile.bucket;
    const Key = key(profile, '.check', randomUUID());
    const bytes = Buffer.from('Safekeep S3 connection check');
    const checks: Record<string, { ok: boolean; error?: string }> = {};
    async function attempt(name: string, action: () => Promise<unknown>) {
      try { await action(); checks[name] = { ok: true }; }
      catch (error) { checks[name] = { ok: false, error: s3Error(error) }; }
    }
    try {
      await attempt('list', () => s3.send(new ListObjectsV2Command({ Bucket, Prefix: key(profile) + '/', MaxKeys: 1 }), options()));
      await attempt('write', () => s3.send(new PutObjectCommand({ Bucket, Key, Body: bytes }), options()));
      if (checks.write.ok) {
        await attempt('read', async () => {
          const result = await s3.send(new GetObjectCommand({ Bucket, Key }), options());
          if (!result.Body || !Buffer.from(await result.Body.transformToByteArray()).equals(bytes)) throw new Error();
        });
        await attempt('delete', () => s3.send(new DeleteObjectCommand({ Bucket, Key }), options()));
      }
      return checks;
    } finally { s3.destroy(); }
  }

  async storageUsage(profile: S3Profile, storageId: string) {
    const s3 = client(profile);
    const prefix = key(profile) + '/';
    const signal = AbortSignal.timeout(60_000);
    let token: string | undefined;
    let bytes = 0;
    let objects = 0;
    try {
      do {
        const result = await s3.send(new ListObjectsV2Command({ Bucket: profile.bucket, Prefix: prefix, ContinuationToken: token }), { abortSignal: signal });
        const named = [];
        for (const item of result.Contents ?? []) {
          if (!item.Key?.startsWith(prefix)) continue;
          const [job, run, third, file, extra] = item.Key.slice(prefix.length).split('/');
          const namedFile = third !== undefined && (isArchiveFile(third) || third === 'manifest.json' ||
            /^.{1,160}-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}[+-]\d{4}(?:\.dump|\.sql\.gz|\.archive\.gz|\.snapshot|\.jsonl\.gz|\.bin|\.tar|\.manifest\.json)$/u.test(third));
          if (file === undefined && (/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z-/.test(run ?? '')) &&
              isUuid(job.slice(-36)) && isUuid(run.slice(-36)) && namedFile) {
            named.push({ key: item.Key, size: item.Size ?? 0 });
          } else if (isUuid(job) && isUuid(run) && third === storageId && (isArchiveFile(file) || file === 'manifest.json') && extra === undefined) {
            bytes += item.Size ?? 0;
            objects++;
          }
        }
        for (let offset = 0; offset < named.length; offset += 12) {
          await Promise.all(named.slice(offset, offset + 12).map(async ({ key: Key, size }) => {
            try {
              const head = await s3.send(new HeadObjectCommand({ Bucket: profile.bucket, Key }), { abortSignal: signal });
              if (head.Metadata?.['safekeep-storage-id'] !== storageId) return;
              bytes += size;
              objects++;
            } catch (error) {
              if ((error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode !== 404) throw error;
            }
          }));
        }
        if (!result.IsTruncated) break;
        if (!result.NextContinuationToken || result.NextContinuationToken === token) throw new Error('InvalidS3Listing');
        token = result.NextContinuationToken;
      } while (token);
      return { bytes, objects, measuredAt: Date.now() };
    } catch (error) {
      return { error: s3Error(error) };
    } finally { s3.destroy(); }
  }

  async uploadArchive(target: Target, jobId: string, id: string, directory: string, archive: Archive) {
    // The SDK can retry a buffered upload part within the same backup operation.
    const s3 = client(target.profile, 3);
    const Bucket = target.profile.bucket;
    const Key = archiveKey(target, jobId, id, archive.file);
    const manifest = archiveKey(target, jobId, id, 'manifest.json');
    const body = createReadStream(join(directory, archive.file));
    let stage = 'Запись архива';
    try {
      const upload = new Upload({ client: s3, queueSize: 2, partSize: 8 * 1024 * 1024, leavePartsOnError: false,
        params: { Bucket, Key, Body: body, ContentLength: archive.bytes, ContentType: 'application/octet-stream', Metadata: { sha256: archive.sha256, "safekeep-storage-id": target.id } },
      });
      const timer = setTimeout(() => void upload.abort().catch(() => {}), 6 * 60 * 60 * 1000);
      try { await upload.done(); } finally { clearTimeout(timer); }
      stage = 'Проверка архива';
      const head = await uploadRequest((request) => s3.send(new HeadObjectCommand({ Bucket, Key }), request));
      if (head.ContentLength !== archive.bytes || head.Metadata?.sha256 !== archive.sha256) throw new Error('ArchiveVerificationFailed');
      stage = 'Запись манифеста';
      const content = await readFile(join(directory, 'manifest.json'));
      await uploadRequest((request) => s3.send(new PutObjectCommand({ Bucket, Key: manifest, Body: content, ContentType: 'application/json', Metadata: { 'safekeep-storage-id': target.id } }), request));
      stage = 'Проверка манифеста';
      const manifestHead = await uploadRequest((request) => s3.send(new HeadObjectCommand({ Bucket, Key: manifest }), request));
      if (manifestHead.ContentLength !== content.length) throw new Error('ManifestVerificationFailed');
    } catch (error) {
      throw new S3UploadError(`${stage}: ${s3Error(error)}`, { cause: error });
    } finally { body.destroy(); s3.destroy(); }
  }

  async expireArchive(target: Target, jobId: string, id: string, archive: Archive) {
    const s3 = client(target.profile);
    const Bucket = target.profile.bucket;
    try {
      const keys = [archive.file, 'manifest.json'].map((file) => archiveKey(target, jobId, id, file));
      if (target.s3Path != null) {
        for (const Key of keys) {
          try {
            const head = await s3.send(new HeadObjectCommand({ Bucket, Key }), options());
            if (head.Metadata?.['safekeep-storage-id'] !== target.id) throw new Error('S3ArchiveOwnerMismatch');
          } catch (error) {
            if ((error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode !== 404) throw error;
          }
        }
      }
      for (const Key of keys) await s3.send(new DeleteObjectCommand({ Bucket, Key }), options());
    } finally { s3.destroy(); }
  }

  async archiveUrl(target: Target, jobId: string, id: string, file: ArchiveFile | 'manifest.json', downloadName: string = file) {
    const s3 = client(target.profile);
    try {
      return await getSignedUrl(s3, new GetObjectCommand({ Bucket: target.profile.bucket, Key: archiveKey(target, jobId, id, file),
        ResponseContentDisposition: contentDisposition(downloadName) }), { expiresIn: 900 });
    } finally { s3.destroy(); }
  }

  async verifyArchive(target: Target, jobId: string, id: string, archive: Archive) {
    const s3 = client(target.profile);
    const Bucket = target.profile.bucket;
    try {
      const head = await s3.send(new HeadObjectCommand({ Bucket, Key: archiveKey(target, jobId, id, archive.file) }), options());
      const manifest = await s3.send(new GetObjectCommand({ Bucket, Key: archiveKey(target, jobId, id, 'manifest.json') }), options());
      if (head.ContentLength !== archive.bytes || head.Metadata?.sha256 !== archive.sha256 || !manifest.Body ||
        !manifest.ContentLength || manifest.ContentLength > 64 * 1024) {
        if (manifest.Body && 'destroy' in manifest.Body && typeof manifest.Body.destroy === 'function') manifest.Body.destroy();
        return false;
      }
      const contents = JSON.parse(await manifest.Body.transformToString());
      return contents.runId === id && contents.sha256 === archive.sha256 && contents.bytes === archive.bytes;
    } catch (error) {
      if ((error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode === 404) return false;
      throw error;
    } finally { s3.destroy(); }
  }
}
