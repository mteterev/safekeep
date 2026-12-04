import { api } from '@/shared/api/client';
import type { DeletionMode } from '@/shared/model/deletion';
import type { StoragePolicy } from '@/features/storage/types';
import type { Job, JobInput, Preview, Run, ScheduleInput, SourceInput } from './types';

const base = '/api/backup-jobs';

export const backupsApi = {
  list: () => api<{ jobs: Job[] }>(base),
  create: (input: JobInput) => api<{ job: Job }>(base, input),
  remove: (id: string, mode: DeletionMode) => api<{ deletionMode: DeletionMode }>(`${base}/${id}`, { mode }, 'DELETE'),
  checkSource: (input: SourceInput) => api<{ ok: true }>(`${base}/check-source`, input),
  previewSchedule: (cron: string, timezone: string, draftId: string) => api<{ nextAt: number }>(`${base}/preview-schedule`, { cron, timezone, draftId }),
  history: (id: string) => api<{ runs: Run[]; nextAt: number | null; storage: StoragePolicy }>(`${base}/${id}/runs`),
  schedule: (id: string, input: ScheduleInput) => api<{ job: Job }>(`${base}/${id}/schedule`, input),
  rename: (id: string, name: string) => api<{ job: Job }>(`${base}/${id}/name`, { name }),
  run: (id: string, requestId: string) => api<{ run: Run }>(`${base}/${id}/runs`, { requestId }),
  preview: (id: string, input: StoragePolicy) => api<Preview>(`${base}/${id}/storage/preview`, input),
  saveStorage: (id: string, input: { token: string }) => api<{ storage: StoragePolicy }>(`${base}/${id}/storage`, input),
  retry: (id: string, runId: string, requestId: string, storageId: string) => api<{ accepted: boolean }>(`${base}/${id}/runs/${runId}/retry-uploads`, { requestId, storageId }),
  localDownload: (id: string, runId: string, file: string, panel = false) => `${base}/${id}/runs/${runId}/local/${encodeURIComponent(file)}${panel ? '?copy=panel' : ''}`,
  download: (id: string, runId: string, storageId: string, file: string) => api<{ url: string }>(`${base}/${id}/runs/${runId}/download`, { storageId, file }),
};
