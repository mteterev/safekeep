import { api } from '@/shared/api/client';

export type ThresholdKind = 'node' | 'storage' | 'panel';
type Usage = { bytes: number; objects: number; measuredAt: number } | { error: string; measuredAt: number };
export type Disk = { totalBytes: number; availableBytes: number; measuredAt: string };
export type Settings = { limitGiB: number | null; usage: Usage | null; thresholdExceeded: boolean; disk?: Disk | null };

export const monitoringApi = {
  settings: (kind: ThresholdKind, id: string) => api<Settings>(`/api/monitoring/${kind}/${id}`),
  save: (kind: ThresholdKind, id: string, input: { limitGiB: number | null }) => api<Settings>(`/api/monitoring/${kind}/${id}`, input),
};
