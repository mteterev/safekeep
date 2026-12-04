import type { Job } from '../types';

export const engines = {
  postgres: { name: 'PostgreSQL', port: 5432 }, mysql: { name: 'MySQL', port: 3306 }, mariadb: { name: 'MariaDB', port: 3306 },
  mongodb: { name: 'MongoDB', port: 27017 }, qdrant: { name: 'Qdrant', port: 6333 }, chroma: { name: 'Chroma', port: 8000 },
} as const;
export type Engine = keyof typeof engines;

const statuses: Record<string, string> = {
  pending: 'В очереди панели', succeeded: 'Дамп создан',
  failed: 'Ошибка копирования', interrupted: 'Прерван', cancelled: 'Отменён',
};

export function runStatus(status: string, mode: Job['source']['mode']) {
  if (status === 'queued') return mode === 'direct' ? 'Запускается в панели' : 'Отправляется ноде';
  if (status === 'running') return mode === 'direct' ? 'Панель создаёт дамп' : 'Нода создаёт дамп';
  return statuses[status] ?? status;
}
export const when = (value: number, timeZone: string) => new Intl.DateTimeFormat('ru', {
  dateStyle: 'short', timeStyle: 'medium', timeZone,
}).format(value);

export function sourceLabel(job: Job) {
  const { source } = job;
  if (source.engine === 's3') {
    return ['S3', source.profile?.endpoint, source.profile?.bucket, source.profile?.prefix, job.nodeName && `нода ${job.nodeName}`].filter(Boolean).join(' · ');
  }
  const name = source.engine === 'custom' ? 'Docker Exec' : engines[source.engine ?? 'postgres'].name;
  if (source.mode === 'direct') {
    const host = source.host?.includes(':') ? `[${source.host}]` : source.host;
    const endpoint = `${host ?? ''}${source.port ? `:${source.port}` : ''}`;
    return `${name} · ${[endpoint, source.database, source.collection].filter(Boolean).join('/')}${source.sshConnectionId ? ' · SSH' : ''}`;
  }
  const node = job.nodeName ? `нода ${job.nodeName}` : 'через ноду';
  return `${name} · ${[node, source.container, source.database, source.collection].filter(Boolean).join(' / ')}`;
}

export function archiveLocation(mode: Job['source']['mode'], nodeName?: string | null) {
  if (mode === 'direct') return 'На сервере панели';
  return nodeName ? `На ноде «${nodeName}»` : 'На диске ноды';
}

export function requestKey() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
