import { api } from '@/shared/api/client';

export type Admin = { id: number; login: string };

export const adminsApi = {
  list: () => api<{ admins: Admin[] }>('/api/admins'),
  create: (input: { login: string; password: string }) => api<{ admin: Admin }>('/api/admins', input),
  password: (id: number, input: { password: string; confirmPassword: string }) => api<{ admin: Admin }>(`/api/admins/${id}`, input, 'PATCH'),
  remove: (id: number) => api<{ admin: Admin }>(`/api/admins/${id}`, undefined, 'DELETE'),
};
