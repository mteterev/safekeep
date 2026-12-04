import { Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ApiError } from '../../common/http.ts';
import { decryptSecret } from '../../common/secrets.ts';
import type { Execution } from '#prisma-client';
import { NodeConnections, NodeReplyError, type Receipt } from '../nodes/node-connections.ts';
import { NodesService } from '../nodes/nodes.service.ts';
import { StorageService } from '../storage/storage.service.ts';
import { ExecutionTargets } from '../execution-targets/execution-targets.service.ts';
import { parseManifest } from '../archives/archive-manifest.ts';
import { ExecutionRepository } from './execution.repository.ts';

type CommandConnection = Awaited<ReturnType<ExecutionTargets['connect']>>;

@Injectable()
export class Executor implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly active = new Set<string | null>();
  private timer?: ReturnType<typeof setInterval>;
  private processing = false;
  private stopping = false;
  private linksAt = 0;

  constructor(private readonly repository: ExecutionRepository,
    private readonly nodes: NodesService, private readonly connections: NodeConnections, private readonly storage: StorageService,
    private readonly targets: ExecutionTargets) {}

  onApplicationBootstrap() {
    this.connections.onReceipt(async (nodeId, receipt) => {
      if (this.stopping) return;
      const command = await this.repository.find(receipt.id);
      if (command?.nodeId === nodeId) await this.record(command, receipt);
    });
    this.timer = setInterval(() => void this.tick(), 500);
    this.timer.unref();
    void this.tick();
  }

  onModuleDestroy() { this.stopping = true; clearInterval(this.timer); this.connections.close(); }

  private async tick() {
    if (this.processing || this.stopping) return;
    this.processing = true;
    try {
      const now = Date.now();
      if (now >= this.linksAt) {
        this.linksAt = now + 10_000;
        for (const { id } of await this.nodes.registeredIds()) {
          if (this.stopping) return;
          void this.nodes.link(id).then((link) => link.connect()).catch(() => {});
        }
      }
      for (const { nodeId } of await this.repository.targets()) {
        if (this.stopping) return;
        if (this.active.has(nodeId)) continue;
        this.active.add(nodeId);
        void this.process(nodeId).catch(() => {}).finally(() => this.active.delete(nodeId));
      }
    } catch { console.error('Не удалось проверить очередь команд'); }
    finally { this.processing = false; }
  }

  private async args(command: Execution) {
    const { id, runId, kind } = command;
    const { manifest, job, s3Path } = await this.repository.commandSource(runId);
    const base = { id, runId, kind };
    if (kind === 'dump') return { ...base, source: JSON.parse(decryptSecret(job.source, job.id)) };
    const archive = parseManifest(manifest);
    if (!archive) throw new Error('Archive manifest missing');
    if (kind === 'delete_local' || kind === 'delete_panel') return { ...base, archive };
    if (kind === 'copy_panel') return { ...base, archive, sourceNodeId: job.nodeId };
    if (!command.storageId) throw new Error('Storage destination missing');
    return { ...base, archive, jobId: job.id, s3Path, storageId: command.storageId, profile: await this.storage.profile(command.storageId) };
  }

  private async process(nodeId: string | null) {
    const link = await this.targets.connect(nodeId);
    const active = await this.repository.active(nodeId);
    await Promise.all(active.map(async (command) => {
      const receipt = await link.call<Receipt | null>('status', { id: command.id });
      if (receipt) { await this.record(command, receipt, link); return; }
      const current = await this.repository.find(command.id);
      if (current?.state === 'sending') await this.dispatch(current, link);
      if (current?.state === 'running') await this.repository.accept(nodeId, { id: command.id, runId: command.runId, kind: command.kind,
        state: 'interrupted', startedAt: command.startedAt?.getTime() ?? command.createdAt.getTime(), error: 'Исполнитель не сохранил результат операции' });
    }));

    const running = await this.repository.active(nodeId);
    const slots = 4 - running.length;
    if (slots <= 0 || this.stopping) return;
    let canDump = !running.some(({ kind }) => kind === 'dump');
    const candidates = await this.repository.pending(nodeId, 12, canDump);
    const selected: Execution[] = [];
    for (const command of candidates) {
      if (selected.length >= slots) break;
      if (command.kind === 'dump' && !canDump) continue;
      if (command.kind === 'dump') canDump = false;
      selected.push(command);
    }
    await Promise.allSettled(selected.map((command) => this.dispatch(command, link)));
  }

  private async record(command: Execution, receipt: Receipt, connection?: CommandConnection) {
    if (receipt.state === 'interrupted' && command.kind === 'upload') {
      let uploaded = false;
      try {
        const args = await this.args(command);
        const method = 's3Path' in args && args.s3Path && command.nodeId !== null ? 'verifyS3Named' : 'verifyS3';
        uploaded = await (connection ?? await this.targets.connect(command.nodeId)).call(method, args, 35_000) === true;
      }
      catch (error) { if (command.nodeId !== null && !(error instanceof NodeReplyError)) throw error; }
      if (uploaded) receipt = { ...receipt, state: 'succeeded', error: undefined };
    }
    await this.repository.accept(command.nodeId, receipt);
  }

  private async dispatch(command: Execution, connection: CommandConnection) {
    if (this.stopping || !await this.repository.start(command)) return;
    let args: Awaited<ReturnType<Executor['args']>>;
    try { args = await this.args(command); }
    catch { await this.failure(command, 'Не удалось прочитать настройки команды'); return; }
    if (command.kind === 'delete_local' && command.nodeId !== null && 'archive' in args) {
      try {
        if (!await this.hasAnotherCopy(command.runId, args.archive, connection)) {
          await this.failure(command, 'Не удалось удалить бэкап с ноды: больше нет доступных копий на панели или в S3');
          return;
        }
      } catch {
        await this.failure(command, 'Не удалось удалить бэкап с ноды: не удалось проверить другие копии');
        return;
      }
    }
    let receipt: Receipt;
    try {
      const method = 's3Path' in args && args.s3Path && command.nodeId !== null ? 'startS3Named' : 'start';
      receipt = await connection.call<Receipt>(method, args);
    } catch (error) {
      const code = error instanceof NodeReplyError ? error.code : error instanceof ApiError ? error.message : null;
      if (code === 'node_busy') await this.repository.retryDelivery(command.id);
      else if (error instanceof NodeReplyError && error.status >= 400 && error.status < 500) await this.failure(command, error.code);
      else if (command.nodeId === null) await this.failure(command, code ?? 'Не удалось запустить операцию на панели');
      // An unacknowledged command is reconciled by its ID before it is sent again.
      return;
    }
    await this.record(command, receipt, connection);
  }

  private async hasAnotherCopy(runId: string, archive: unknown, node: CommandConnection) {
    const copies = await this.repository.deletionCopies(runId);
    if (copies.run.job.deletionMode === 'immediate') return true;
    if (copies.panelCopiedAt && !copies.panelDeletedAt &&
        await this.targets.command<boolean>(null, 'verifyLocal', { runId, archive }).catch(() => false)) return true;
    const method = copies.run.s3Path ? 'verifyS3Named' : 'verifyS3';
    for (const { storageId } of copies.copies) {
      try {
        if (await node.call<boolean>(method, { runId, archive, storageId, jobId: copies.run.job.id, s3Path: copies.run.s3Path,
          profile: await this.storage.profile(storageId) }, 35_000)) return true;
      } catch { /* An unverified object cannot authorize deletion. */ }
    }
    return false;
  }

  private failure(command: Execution, error: string) {
    return this.repository.accept(command.nodeId, { id: command.id, runId: command.runId, kind: command.kind,
      state: 'failed', startedAt: Date.now(), error });
  }
}
