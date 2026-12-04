import { Injectable } from '@nestjs/common';
import { join } from 'node:path';
import { ReceiptStore as FileReceipts } from '@safekeep/engine/operations.js';
import { NodeConfig } from '../runtime/node-config.ts';
import type { Kind } from './command.types.ts';

@Injectable()
export class ReceiptStore extends FileReceipts<Kind> {
  constructor(config: NodeConfig) { super(join(config.stateDir, 'receipts')); }
}
