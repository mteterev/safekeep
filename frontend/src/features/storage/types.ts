import type { DeletionMode } from '@/shared/model/deletion';

export type StorageInput = { name: string; endpoint: string; region: string; bucket: string; prefix: string; pathStyle: boolean; accessKey: string; secretKey: string };
export type Profile = { id: string; name: string; endpoint: string; region: string; bucket: string; prefix: string; pathStyle: boolean; deletionMode: DeletionMode | null; locationLocked: boolean };
export type StorageSettings = { localDays: number; panelDays?: number; targets: { id: string; days: number }[] };
export type StoragePolicy = StorageSettings & { revision: number };

export type StorageCheck = Record<string, { ok: boolean; error?: string }>;
export type StorageUsage = { error: string } | { bytes: number; objects: number; measuredAt: number };
