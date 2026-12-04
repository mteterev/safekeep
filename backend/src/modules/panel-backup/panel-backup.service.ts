import { Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, backup } from 'node:sqlite';
import { sendFile } from '../../common/file-download.ts';
import { ApiError } from '../../common/http.ts';
import { databasePath } from '../../database/location.ts';

@Injectable()
export class PanelBackupService {
  private running = false;

  async download(request: Request, response: Response) {
    if (request.method === 'HEAD') { response.status(405).end(); return; }
    if (this.running) throw new ApiError(409, 'Панель уже готовит копию SQLite');
    this.running = true;
    let staging: string | undefined;
    try {
      staging = await mkdtemp(join(tmpdir(), 'safekeep-panel-backup-'));
      const path = join(staging, 'panel.sqlite');
      const source = new DatabaseSync(databasePath, { readOnly: true, timeout: 5000 });
      try { await backup(source, path); }
      finally { source.close(); }
      if (!response.destroyed) {
        const name = `safekeep-panel-${new Date().toISOString().slice(0, 10)}.sqlite`;
        await sendFile(path, name, request, response, false);
      }
    } finally {
      try { if (staging) await rm(staging, { recursive: true, force: true }); }
      finally { this.running = false; }
    }
  }
}
