import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { Injectable } from '@nestjs/common';
import ssh2 from 'ssh2';
import { ApiError, isUuid } from '../../common/http.ts';
import { decryptSecret, encryptSecret } from '../../common/secrets.ts';
import { PrismaService } from '../../database/prisma.service.ts';
import { verifySshLogin } from './tunnel.ts';

export type SshSettings = { host: string; port: number; username: string; privateKey?: string; passphrase?: string; password?: string; fingerprint: string };

function authentication(input: Record<string, unknown>) {
  if (input.method === 'password') {
    const { password } = input;
    if (typeof password !== 'string' || !password.length || password.length > 512 || password.includes('\0')) throw new ApiError(400, 'Укажите пароль SSH');
    return { password };
  }
  if (input.method !== 'key') throw new ApiError(400, 'Выберите способ входа по SSH');
  const { privateKey } = input;
  const passphrase = typeof input.passphrase === 'string' ? input.passphrase : '';
  if (typeof privateKey !== 'string' || privateKey.length > 12_000 || passphrase.length > 512) throw new ApiError(400, 'Проверьте файл ключа и пароль к нему');
  const parsed = ssh2.utils.parseKey(privateKey.trim(), passphrase || undefined);
  if (parsed instanceof Error || Array.isArray(parsed) || !parsed.isPrivateKey()) {
    throw new ApiError(400, 'Не удалось прочитать приватный ключ. Если ключ зашифрован, укажите пароль к нему');
  }
  return { privateKey: privateKey.trim(), passphrase };
}

function field(value: unknown, max: number) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x1f\x7f]/.test(value)) {
    throw new ApiError(400, 'Проверьте настройки SSH');
  }
  return value.trim();
}

const openDump = ['pending', 'sending', 'running'] as const;

function published(id: string, name: string, settings: SshSettings) {
  return { id, name, host: settings.host, port: settings.port, username: settings.username, method: settings.password !== undefined ? 'password' as const : 'key' as const };
}

function endpoint(input: Record<string, unknown>) {
  const host = field(input.host, 253).replace(/^\[(.+)\]$/, '$1');
  const { port } = input;
  if ((!isIP(host) && !/^[a-z0-9][a-z0-9.-]*$/i.test(host)) ||
      typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) throw new ApiError(400, 'Проверьте адрес и порт SSH');
  return { host, port, username: field(input.username, 128) };
}

function credentials(input: Record<string, unknown>, current?: SshSettings) {
  if (input.method === 'password') {
    if (typeof input.password !== 'string' || !input.password.length) {
      if (!current?.password) throw new ApiError(400, 'Укажите пароль SSH');
      return { password: current.password };
    }
    return authentication(input);
  }
  if (typeof input.privateKey !== 'string' || !input.privateKey.length) {
    if (!current?.privateKey) throw new ApiError(400, 'Выберите файл приватного ключа');
    return { privateKey: current.privateKey, passphrase: current.passphrase };
  }
  return authentication(input);
}

@Injectable()
export class SshConnections {
  constructor(private readonly db: PrismaService) {}

  private async row(id: string) {
    if (!isUuid(id)) throw new ApiError(404, 'SSH-подключение не найдено');
    const profile = await this.db.sshConnection.findUnique({ where: { id } });
    if (!profile) throw new ApiError(404, 'SSH-подключение не найдено');
    return { profile, settings: JSON.parse(decryptSecret(profile.settings, id)) as SshSettings };
  }

  async list() {
    const rows = await this.db.sshConnection.findMany({ orderBy: [{ name: 'asc' }, { id: 'asc' }] });
    return rows.map((row) => published(row.id, row.name, JSON.parse(decryptSecret(row.settings, row.id)) as SshSettings));
  }

  async settings(id: string): Promise<SshSettings> {
    return (await this.row(id)).settings;
  }

  async create(input: Record<string, unknown>) {
    const id = randomUUID();
    const name = field(input.name, 100);
    const connection = { ...endpoint(input), ...credentials(input) };
    const settings: SshSettings = { ...connection, fingerprint: await verifySshLogin(connection) };
    await this.db.sshConnection.create({ data: { id, name, settings: encryptSecret(JSON.stringify(settings), id) } });
    return published(id, name, settings);
  }

  async update(id: string, input: Record<string, unknown>) {
    const { profile, settings: current } = await this.row(id);
    const name = field(input.name, 100);
    const address = endpoint(input);
    const auth = credentials(input, current);
    const sameLogin = address.host === current.host && address.port === current.port && address.username === current.username &&
      ('password' in auth ? auth.password === current.password && current.privateKey === undefined : auth.privateKey === current.privateKey && (auth.passphrase ?? '') === (current.passphrase ?? '') && current.password === undefined);
    const connection = { ...address, ...auth };
    const settings: SshSettings = { ...connection, fingerprint: sameLogin ? current.fingerprint : await verifySshLogin(address.host === current.host && address.port === current.port ? { ...connection, fingerprint: current.fingerprint } : connection) };
    await this.db.sshConnection.update({ where: { id: profile.id }, data: { name, settings: encryptSecret(JSON.stringify(settings), profile.id) } });
    return published(profile.id, name, settings);
  }

  async remove(id: string) {
    await this.row(id);
    const jobs = await this.db.backupJob.findMany({ select: { id: true, name: true, source: true, deletionMode: true } });
    const used = jobs.flatMap((job) => {
      const source = JSON.parse(decryptSecret(job.source, job.id)) as { sshConnectionId?: string };
      return source.sshConnectionId === id ? [job] : [];
    });
    const active = used.filter((job) => job.deletionMode === null);
    if (active.length) {
      const names = active.slice(0, 5).map((job) => `«${job.name}»`).join(', ');
      const more = active.length > 5 ? ` и ещё ${active.length - 5}` : '';
      throw new ApiError(409, `Подключение используют задания ${names}${more}. Сначала удалите эти задания: пока они действуют, реквизиты останутся на месте.`);
    }
    const retiring = used.filter((job) => job.deletionMode !== null);
    if (retiring.length && await this.db.execution.count({ where: { kind: 'dump', state: { in: [...openDump] }, run: { jobId: { in: retiring.map((job) => job.id) } } } })) {
      throw new ApiError(409, 'Задание ещё создаёт архив через это подключение. Дождитесь конца запуска: после него подключение можно удалить.');
    }
    await this.db.sshConnection.delete({ where: { id } });
    return { removed: true as const };
  }
}
