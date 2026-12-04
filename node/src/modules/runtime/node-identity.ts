import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeConfig } from './node-config.ts';

@Injectable()
export class NodeIdentity {
  readonly id: string;

  constructor(config: NodeConfig) {
    const identityPath = join(config.stateDir, 'node-id');
    if (!existsSync(identityPath)) {
      const temporaryPath = join(config.stateDir, `.node-id-${randomUUID()}`);
      writeFileSync(temporaryPath, randomUUID(), { mode: 0o600 });
      renameSync(temporaryPath, identityPath);
    }
    this.id = readFileSync(identityPath, 'utf8').trim();
    if (!/^[0-9a-f-]{36}$/.test(this.id)) throw new Error('Invalid persisted node ID');
  }
}
