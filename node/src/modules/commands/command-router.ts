import { Injectable } from '@nestjs/common';
import { apiError, identifier, type RecordValue } from '../../common/protocol.ts';
import { dispatchCommand } from '@safekeep/engine/command-router.js';
import type { CommandMethod } from '@safekeep/engine/command-protocol.js';
import { parseArchive } from '../archives/archive-format.ts';
import { parseProfile } from '../storage/s3-profile.ts';
import { S3StorageService } from '../storage/s3-storage.service.ts';
import type { Receipt } from './command.types.ts';
import { OperationsService } from './operations.service.ts';

@Injectable()
export class CommandRouter {
  constructor(private readonly operations: OperationsService, private readonly storage: S3StorageService) {}

  async dispatch(method: unknown, args: RecordValue, publish: (receipt: Receipt) => void): Promise<unknown> {
    return dispatchCommand(method as CommandMethod, args, {
      start: (input) => this.operations.start(input, publish),
      status: (id) => this.operations.status(id),
      checkSource: (source) => this.operations.checkSource(source),
    }, this.storage, { id: identifier, archive: parseArchive, profile: parseProfile, error: (code) => apiError(400, code) });
  }
}
