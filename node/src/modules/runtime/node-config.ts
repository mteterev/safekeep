import { Injectable } from '@nestjs/common';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function mounted(path: string, fallback: string) {
  return existsSync(path) ? path : fallback;
}

function nodeSecret(stateDir: string) {
  const fromEnv = process.env.SAFEKEEP_NODE_SECRET;
  if (fromEnv !== undefined) return fromEnv.trim();
  const secretPath = existsSync('/node.secret') ? '/node.secret' : resolve(stateDir, 'node.secret');
  return existsSync(secretPath) ? readFileSync(secretPath, 'utf8').trim() : '';
}

@Injectable()
export class NodeConfig {
  readonly archiveDir = resolve(mounted('/backups', './backups'));
  readonly stateDir = resolve(mounted('/state', './state'));
  readonly inventorySocket = '/run/safekeep/inventory.sock';
  readonly secret: string;

  constructor() {
    mkdirSync(this.archiveDir, { recursive: true });
    mkdirSync(this.stateDir, { recursive: true });
    const secret = nodeSecret(this.stateDir);
    if (!/^[!-~]{24,256}$/.test(secret)) {
      throw new Error('Задайте SAFEKEEP_NODE_SECRET: 24–256 печатных ASCII-символов без пробелов');
    }
    this.secret = secret;
  }
}
