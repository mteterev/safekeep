import type { CommandMethod } from '@safekeep/engine/command-protocol.js';
import { Injectable } from '@nestjs/common';
import { DirectBackupService } from '../direct-backup/direct-backup.service.ts';
import { NodesService } from '../nodes/nodes.service.ts';

type CommandConnection = {
  call<T>(method: CommandMethod, args: Record<string, unknown>, timeout?: number): Promise<T>;
};

@Injectable()
export class ExecutionTargets {
  constructor(private readonly direct: DirectBackupService, private readonly nodes: NodesService) {}

  async connect(nodeId: string | null): Promise<CommandConnection> {
    if (nodeId === null) return this.direct;
    const link = await this.nodes.link(nodeId);
    await link.connect();
    return link;
  }

  command<T = unknown>(nodeId: string | null, method: CommandMethod, args: Record<string, unknown>, timeout?: number) {
    return nodeId === null ? this.direct.call<T>(method, args) : this.nodes.command<T>(nodeId, method, args, timeout);
  }
}
