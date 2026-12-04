import type { Receipt } from './operations.ts';

export const commandProtocolVersion = 1;
export const isCommandId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);

export type CommandArgs = Record<string, unknown>;
export type CommandMethod = 'start' | 'startS3Named' | 'status' | 'checkSource' | 'verifyLocal' |
  'checkS3' | 'usage' | 'verifyS3' | 'verifyS3Named' | 'download' | 'downloadS3Named';

export const commandMethods: ReadonlySet<string> = new Set<CommandMethod>(['start','startS3Named','status','checkSource','verifyLocal','checkS3','usage','verifyS3','verifyS3Named','download','downloadS3Named']);

export type CommandRequest = { id: string; method: CommandMethod; args: CommandArgs };
export type CommandFrame =
  | { type: 'hello'; protocol: typeof commandProtocolVersion; nodeId: string }
  | { type: 'operation'; receipt: Receipt }
  | { type: 'reply'; id: string; result: unknown }
  | { type: 'reply'; id: string; status: number; error: string };

function record(value: unknown): value is CommandArgs {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isCommandRequest(value: unknown): value is CommandRequest {
  return record(value) && isCommandId(value.id) && typeof value.method === 'string' && commandMethods.has(value.method) && record(value.args);
}

const receiptStates = new Set(['running', 'succeeded', 'failed', 'interrupted']);
const finiteTimestamp = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value);

export function isReceipt(value: unknown): value is Receipt {
  return record(value) && isCommandId(value.id) && isCommandId(value.runId) &&
    typeof value.kind === 'string' && typeof value.state === 'string' && receiptStates.has(value.state) &&
    finiteTimestamp(value.startedAt) && (value.finishedAt === undefined || finiteTimestamp(value.finishedAt)) &&
    (value.error === undefined || typeof value.error === 'string');
}

export function isCommandFrame(value: unknown): value is CommandFrame {
  if (!record(value)) return false;
  switch (value.type) {
    case 'hello': return value.protocol === commandProtocolVersion && isCommandId(value.nodeId);
    case 'operation': return isReceipt(value.receipt);
    case 'reply':
      if (!isCommandId(value.id)) return false;
      if ('error' in value) {
        return typeof value.error === 'string' && typeof value.status === 'number' &&
          Number.isInteger(value.status) && value.status >= 400 && value.status <= 599;
      }
      return 'result' in value;
    default: return false;
  }
}
