import { api } from '@/shared/api/client';

export type Mode = 'warnings' | 'all';
export type Settings = { username: string | null; state: 'disabled' | 'connecting' | 'online' | 'error'; mode: Mode | null };
export type LinkCode = { code: string; url: string; expiresAt: number };

export const telegramApi = {
  settings: () => api<Settings>('/api/telegram'),
  configure: (token: string) => api<Settings>('/api/telegram/config', { token }),
  link: () => api<LinkCode>('/api/telegram/link', {}),
  unlink: () => api<Settings>('/api/telegram/unlink', {}),
  mode: (mode: Mode) => api<Settings>(`/api/telegram/preferences/${mode}`, {}),
};
