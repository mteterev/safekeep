import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Receipt<Kind extends string = string> = {
  id: string; runId: string; kind: Kind; state: 'running' | 'succeeded' | 'failed' | 'interrupted';
  startedAt: number; finishedAt?: number; result?: unknown; error?: string;
};

export class ReceiptStore<Kind extends string> {
  constructor(private readonly directory: string) {}

  save(receipt: Receipt<Kind>) {
    mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    const temporary = join(this.directory, receipt.id + '.tmp');
    writeFileSync(temporary, JSON.stringify(receipt), { mode: 0o600, flush: true });
    renameSync(temporary, join(this.directory, receipt.id + '.json'));
  }

  find(id: string): Receipt<Kind> | null {
    try { return JSON.parse(readFileSync(join(this.directory, id + '.json'), 'utf8')); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }
}

type ArchiveRecovery<Kind extends string> = {
  publishes(kind: Kind): boolean;
  readManifest(id: string): Promise<unknown>;
  cleanStaging(id: string): Promise<void>;
};

export class OperationRunner<Kind extends string> {
  private readonly active = new Map<string, Kind>();

  constructor(private readonly receipts: ReceiptStore<Kind>, private readonly archives: ArchiveRecovery<Kind>,
    private readonly interrupted: string, private readonly conflict: (code: string) => Error) {}

  async status(id: string) {
    const receipt = this.receipts.find(id);
    if (!receipt || receipt.state !== 'running' || this.active.has(id)) return receipt;
    const publishes = this.archives.publishes(receipt.kind);
    const archive = publishes ? await this.archives.readManifest(receipt.runId) : null;
    if (publishes && !archive && !this.active.has(id)) await this.archives.cleanStaging(receipt.runId);
    const latest = this.receipts.find(id);
    if (!latest || latest.state !== 'running' || this.active.has(id)) return latest;
    const finishedAt = Date.now();
    const completed: Receipt<Kind> = archive ? { ...latest, state: 'succeeded', result: archive, finishedAt } :
      { ...latest, state: 'interrupted', error: this.interrupted, finishedAt };
    this.receipts.save(completed);
    return completed;
  }

  start(id: string, runId: string, kind: Kind, prepare: () => (receipt: Receipt<Kind>) => Promise<unknown>,
    onError: (reason: unknown) => string, publish: (receipt: Receipt<Kind>) => void = () => {}) {
    const previous = this.receipts.find(id);
    if (previous) {
      if (previous.kind !== kind || previous.runId !== runId) throw this.conflict('operation_id_conflict');
      return this.status(id);
    }
    if (this.active.size >= 4 || (kind === 'dump' && [...this.active.values()].some((value) => value === 'dump'))) throw this.conflict('node_busy');
    const run = prepare();
    const receipt: Receipt<Kind> = { id, runId, kind, state: 'running', startedAt: Date.now() };
    this.receipts.save(receipt);
    this.active.set(id, kind);
    void Promise.resolve().then(() => run(receipt)).then(
      (result): Receipt<Kind> => ({ ...receipt, state: 'succeeded', result, finishedAt: Date.now() }),
      (error): Receipt<Kind> => ({ ...receipt, state: 'failed', finishedAt: Date.now(), error: onError(error) }),
    ).then((result) => { this.receipts.save(result); publish(result); })
      .catch(() => console.error('Не удалось сохранить результат операции'))
      .finally(() => this.active.delete(id));
    return receipt;
  }
}
