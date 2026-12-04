import { api } from '@/shared/api/client';
import type { DeletionMode } from '@/shared/model/deletion';
import type { Profile, StorageCheck, StorageInput, StorageUsage } from './types';

export const storageApi = {
  list: () => api<{ storages: Profile[] }>('/api/storages'),
  create: (input: StorageInput) => api<{ storage: Profile }>('/api/storages', input),
  update: (id: string, input: StorageInput) => api<{ storage: Profile }>(`/api/storages/${id}`, input, 'PATCH'),
  remove: (id: string, mode: DeletionMode) => api<{ deletionMode: DeletionMode }>(`/api/storages/${id}`, { mode }, 'DELETE'),
  check: (id: string) => api<StorageCheck>(`/api/storages/${id}/check`, {}),
  usage: (id: string) => api<StorageUsage>(`/api/storages/${id}/usage`, {}),
};
