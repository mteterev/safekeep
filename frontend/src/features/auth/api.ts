import { api } from '@/shared/api/client';

export type User = { id: number; login: string };

export type Credentials = { login: string; password: string };

export const authApi = {
  session: () => api<{ user: User }>('/api/session'),
  setupStatus: () => api<{ required: boolean }>('/api/setup'),
  setup: (input: Credentials & { confirmPassword: string }) => api<{ user: User }>('/api/setup', input),
  signIn: (input: Credentials) => api<{ ok: boolean }>('/api/session', input),
  signOut: () => api<{ ok: boolean }>('/api/logout', {}),
};
