import { Injectable } from '@nestjs/common';
import { connect } from 'node:net';
import { dumpDatabase } from '@safekeep/engine/dump-database.js';
import { apiError } from '../../common/protocol.ts';
import { LocalArchives } from '../archives/local-archives.service.ts';
import { InventoryService } from '../inventory/inventory.service.ts';
import { parseCustomExecSource } from '../inventory/exec-source.ts';
import { parseSource } from './source.ts';
import { checkS3Source, dumpS3Source, parseS3Source } from '@safekeep/engine/engines/s3.js';

@Injectable()
export class DatabaseBackups {
  constructor(private readonly archives: LocalArchives, private readonly inventory: InventoryService) {}

  async create(runId: string, value: unknown) {
    if (value && typeof value === 'object' && 'engine' in value && value.engine === 's3' && 'profile' in value) {
      const source = parseS3Source(value.profile);
      return this.archives.publish(runId, 's3', (directory, destination) => dumpS3Source(source, directory, destination));
    }
    const custom = parseCustomExecSource(value);
    if (custom) return this.archives.publish(runId, 'custom', async (_directory, destination) => {
      await this.inventory.dumpCustomExec(custom, destination);
      return { details: { container: custom.container } };
    });
    const source = parseSource(value);
    await this.inventory.requireSharedNetwork(source.container);
    return this.archives.publish(runId, source.engine, (staging, destination) => dumpDatabase(source, staging, destination));
  }

  async check(value: unknown) {
    if (value && typeof value === 'object' && 'engine' in value && value.engine === 's3' && 'profile' in value) {
      try { await checkS3Source(parseS3Source(value.profile)); }
      catch (error) { throw apiError(422, error instanceof Error ? error.message : 'Не удалось прочитать источник S3'); }
      return { ok: true };
    }
    const custom = parseCustomExecSource(value);
    if (custom) {
      await this.inventory.checkCustomExec(custom);
      return { ok: true };
    }
    const source = parseSource(value);
    try { await this.inventory.requireSharedNetwork(source.container); }
    catch (error) { throw apiError(422, error instanceof Error ? error.message : 'Не удалось проверить сеть Docker'); }
    await new Promise<void>((resolve, reject) => {
      const socket = connect({ host: source.container, port: source.port, signal: AbortSignal.timeout(6000) });
      socket.once('connect', () => { socket.destroy(); resolve(); });
      socket.once('error', () => reject(apiError(422, 'Нода не может подключиться к порту контейнера. Проверьте порт и сеть Docker.')));
    });
    return { ok: true };
  }
}
