import { Controller, Get, Param, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { join } from 'node:path';
import { sendArchiveFile } from '@safekeep/engine/file-download.js';
import { apiError, identifier } from '../../common/protocol.ts';
import { NodeAuth } from '../runtime/node-auth.ts';
import { LocalArchives } from './local-archives.service.ts';

@Controller('v1/archives')
@UseGuards(NodeAuth)
export class LocalDownloadController {
  constructor(private readonly archives: LocalArchives) {}

  @Get(':runId/:file')
  async download(@Param('runId') rawId: string, @Param('file') file: string, @Req() request: Request, @Res() response: Response) {
    const runId = identifier(rawId);
    const archive = await this.archives.readManifest(runId);
    if (!archive || (file !== archive.file && file !== 'manifest.json')) throw apiError(404, 'local_archive_missing');
    try { await sendArchiveFile(join(this.archives.directory(runId), file), file, request, response); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw apiError(404, 'local_archive_missing');
      throw error;
    }
  }
}
