import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ApiError } from '../../common/http.ts';
import { decryptSecret, encryptSecret } from '../../common/secrets.ts';
import type { Storage } from '#prisma-client';
import { ExecutionTargets } from '../execution-targets/execution-targets.service.ts';
import { StorageRepository } from './storage.repository.ts';

export type StorageProfile = { endpoint: string; region: string; bucket: string; prefix: string; pathStyle: boolean; accessKey: string; secretKey: string };
type UsageMeasurement = { bytes: number; objects: number; measuredAt: number } | { error: string };
const text = (value: unknown, max: number): value is string => typeof value === 'string' && !!value.trim() && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);

function profile(storage: Storage): StorageProfile { return JSON.parse(decryptSecret(storage.profile, storage.id)); }

function view(storage: Storage, locationLocked: boolean) {
  const { endpoint, region, bucket, prefix, pathStyle } = profile(storage);
  return { id: storage.id, name: storage.name, endpoint, region, bucket, prefix, pathStyle, deletionMode: storage.deletionMode, locationLocked };
}

function settingsFrom(input: Record<string, unknown>, previous?: StorageProfile) {
  const { name, endpoint, region, bucket, prefix, pathStyle } = input;
  const accessKey = typeof input.accessKey === 'string' && input.accessKey.length ? input.accessKey : previous?.accessKey;
  const secretKey = typeof input.secretKey === 'string' && input.secretKey.length ? input.secretKey : previous?.secretKey;
  if (!text(name, 100) || !text(endpoint, 400) || !text(region, 100) || !text(bucket, 255) || typeof prefix !== 'string' || prefix.length > 500 ||
      /[\x00-\x1f\x7f\\]/.test(prefix) || prefix.split('/').some((part) => part === '.' || part === '..') ||
      typeof pathStyle !== 'boolean' || !text(accessKey, 512) || !text(secretKey, 512)) throw new ApiError(400, 'Проверьте настройки S3');
  let url: URL;
  try {
    url = new URL(endpoint.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error();
  } catch { throw new ApiError(400, 'Укажите HTTP(S)-адрес S3 без бакета, пароля и пути'); }
  const settings: StorageProfile = { endpoint: url.origin, region: region.trim(), bucket: bucket.trim(), prefix: prefix.replace(/^\/+|\/+$/g, ''), pathStyle, accessKey, secretKey };
  return { name: name.trim(), settings };
}

@Injectable()
export class StorageService {
  constructor(private readonly repository: StorageRepository, private readonly targets: ExecutionTargets) {}

  async read(id: string) {
    const storage = await this.repository.find(id);
    if (!storage) throw new ApiError(404, 'S3-хранилище не найдено');
    return storage;
  }

  async list() {
    const [storages, live] = await Promise.all([this.repository.list(), this.repository.liveIds()]);
    const locked = new Set(live.map((item) => item.id));
    return storages.map((storage) => view(storage, locked.has(storage.id)));
  }
  async profile(id: string) { return profile(await this.read(id)); }

  async active(id: string) {
    const storage = await this.read(id);
    if (storage.deletionMode) throw new ApiError(409, 'S3-хранилище ожидает очистки');
    return storage;
  }

  async create(input: Record<string, unknown>) {
    const { name, settings } = settingsFrom(input);
    const id = randomUUID();
    return view(await this.repository.create({ id, name, profile: encryptSecret(JSON.stringify(settings), id), deletionMode: null }), false);
  }

  async update(id: string, input: Record<string, unknown>) {
    const storage = await this.active(id);
    const current = profile(storage);
    const { name, settings } = settingsFrom(input, current);
    const locationLocked = (await this.repository.liveIds()).some((item) => item.id === id);
    if (locationLocked && (settings.endpoint !== current.endpoint || settings.bucket !== current.bucket || settings.prefix !== current.prefix)) {
      throw new ApiError(409, 'В этом хранилище есть копии заданий. Адрес, бакет и префикс менять нельзя: очистка ищет объекты по текущим настройкам. Можно сменить имя, регион, ключи и способ адресации.');
    }
    return view(await this.repository.update(id, { name, profile: encryptSecret(JSON.stringify(settings), id) }), locationLocked);
  }

  async check(id: string) {
    return this.targets.command(null, 'checkS3', { profile: profile(await this.active(id)) }, 65_000);
  }

  async usage(id: string) {
    return this.targets.command<UsageMeasurement>(null, 'usage', { profile: profile(await this.active(id)), storageId: id }, 65_000);
  }
}
