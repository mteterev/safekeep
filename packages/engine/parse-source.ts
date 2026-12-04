import { isIP } from 'node:net';
const isUuid = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
import { parseS3Source } from './engines/s3.ts';

const engines = ['postgres', 'mysql', 'mariadb', 'mongodb', 'qdrant', 'chroma'] as const;
type Engine = typeof engines[number];

const valid = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 512 && !/[\x00-\x1f\x7f]/.test(value);

function requiredName(value: unknown, message: string) {
  if (!valid(value) || value === '.' || value === '..') throw new Error(message);
  return value;
}

function optional(value: unknown) {
  if (value === undefined || value === '') return '';
  if (!valid(value)) throw new Error('Проверьте реквизиты источника');
  return value;
}

function parseHost(value: unknown) {
  const input = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const host = input.startsWith('[') && input.endsWith(']') ? input.slice(1, -1) : input;
  const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
  if (!isIP(host) && (!host || host.length > 253 || !host.replace(/\.$/, '').split('.').every((part) => dnsLabel.test(part)))) {
    throw new Error('Укажите домен или IP-адрес базы без протокола и порта');
  }
  return host;
}

export function parseSource(raw: Record<string, unknown>) {
  const { container, host, port } = raw;
  const mode = raw.mode ?? (raw.nodeId === undefined || raw.nodeId === null ? 'direct' : 'node-network');
  if (mode !== 'direct' && mode !== 'docker-exec' && mode !== 'node-network') throw new Error('Выберите способ подключения');
  const engine = raw.engine === undefined ? 'postgres' : raw.engine;
  if (engine === 's3') {
    if (mode === 'docker-exec' || raw.sshConnectionId !== undefined) throw new Error('Выберите панель или ноду для источника S3');
    try { return { ...parseS3Source(raw.profile), mode } as const; }
    catch { throw new Error('Проверьте параметры источника S3'); }
  }
  if (mode === 'docker-exec') {
    if (engine !== 'custom') throw new Error('Docker Exec запускает указанную команду, а не штатный дамп базы');
    const { command } = raw;
    if (typeof container !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(container)) throw new Error('Выберите Docker-контейнер');
    if (typeof command !== 'string' || !command.trim() || Buffer.byteLength(command) > 4096 || command.includes('\0')) {
      throw new Error('Укажите команду Docker Exec размером до 4096 байт');
    }
    return { mode, engine, container, command } as const;
  }
  if (!engines.includes(engine as Engine)) throw new Error('Выберите поддерживаемую БД');
  const ssl = raw.ssl;
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535 || (ssl !== 'disable' && ssl !== 'require')) {
    throw new Error('Проверьте порт и TLS источника');
  }
  if (mode !== 'direct' && (typeof container !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(container))) {
    throw new Error('Выберите Docker-контейнер');
  }

  const sshConnectionId = raw.sshConnectionId;
  if (sshConnectionId !== undefined && (mode !== 'direct' || !isUuid(sshConnectionId))) throw new Error('Выберите SSH-подключение');
  if (sshConnectionId && ssl === 'require' && engine !== 'postgres' && engine !== 'mysql') {
    throw new Error('Для этой БД TLS через SSH-туннель пока недоступен. Используйте прямое подключение с TLS');
  }
  const base = { engine: engine as Engine, mode, port, ssl, ...(mode === 'direct' ? { host: parseHost(host), sshConnectionId } : { container }) } as const;
  if (engine === 'qdrant' || engine === 'chroma') {
    const collection = requiredName(raw.collection, 'Укажите имя коллекции');
    const common = { ...base, collection, apiKey: optional(raw.apiKey) };
    if (engine === 'qdrant') return common;
    return { ...common, tenant: requiredName(raw.tenant, 'Укажите тенант Chroma'), database: requiredName(raw.database, 'Укажите базу Chroma') };
  }

  const database = requiredName(raw.database, 'Укажите имя базы данных');
  const user = optional(raw.user);
  const password = optional(raw.password);
  if (engine === 'mongodb') {
    if (Boolean(user) !== Boolean(password)) throw new Error('Укажите логин и пароль MongoDB вместе');
    return { ...base, database, user, password, authDatabase: requiredName(raw.authDatabase || 'admin', 'Укажите базу аутентификации') };
  }
  if (!user || !password) throw new Error('Укажите логин и пароль источника');
  return { ...base, database, user, password };
}
