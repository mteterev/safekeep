import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { panelArchiveDirectory } from '../../common/panel-archive.ts';
import { ArchiveFiles } from '@safekeep/engine/archive-files.js';
import { parseArchive } from '@safekeep/engine/parse-archive.js';

@Injectable()
export class LocalArchives extends ArchiveFiles {
  constructor() { super(panelArchiveDirectory()); }

  async receive(runId: string, value: Record<string, unknown>, input: Readable) {
    const archive = parseArchive(value);
    const staging = this.staging(runId);
    const hash = createHash('sha256');
    let bytes = 0;
    try {
      await mkdir(this.root, { recursive: true, mode: 0o700 });
      await mkdir(staging, { mode: 0o700 });
      const checksum = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          bytes += chunk.length;
          if (bytes > archive.bytes) { done(new Error('Размер копии на панели превышает размер архива')); return; }
          hash.update(chunk);
          done(null, chunk);
        },
      });
      await pipeline(input, checksum, createWriteStream(join(staging, archive.file), { flags: 'wx', mode: 0o600 }));
      if (bytes !== archive.bytes || hash.digest('hex') !== archive.sha256) throw new Error('Размер или SHA-256 копии на панели не совпадает');
      await writeFile(join(staging, 'manifest.json'), JSON.stringify({ ...value, runId }, null, 2), { flag: 'wx', mode: 0o600 });
      await rename(staging, this.directory(runId));
    } finally { input.destroy(); await this.cleanStaging(runId); }
  }
}
