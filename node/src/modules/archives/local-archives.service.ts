import { Injectable } from '@nestjs/common';
import { NodeConfig } from '../runtime/node-config.ts';
import { ArchiveFiles } from '@safekeep/engine/archive-files.js';

@Injectable()
export class LocalArchives extends ArchiveFiles {
  constructor(config: NodeConfig) { super(config.archiveDir); }
}
