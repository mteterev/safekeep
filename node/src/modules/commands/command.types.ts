import type { Receipt as OperationReceipt } from '@safekeep/engine/operations.js';

export type Kind = 'dump' | 'upload' | 'delete_local' | 'delete_cloud';
export type Receipt = OperationReceipt<Kind>;
