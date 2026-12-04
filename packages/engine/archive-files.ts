import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, readFile, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { archiveFiles, archiveFormats, type ArchiveFile, type Engine } from './archive-format.ts';
import { parseArchive } from './parse-archive.ts';

export type ArchiveProduct = { details: object; expectedBytes?: number; expectedSha?: string };
export type ArchiveProducer = (staging: string, destination: string) => Promise<ArchiveProduct>;

export class ArchiveFiles {
  constructor(protected readonly root: string) {}

  directory(runId: string) { return join(this.root, runId); }
  staging(runId: string) { return this.directory(`.${runId}.tmp`); }

  async cleanStaging(runId: string) {
    const directory = this.staging(runId);
    await Promise.allSettled([...archiveFiles, 'manifest.json', '.pgpass', 'mysql.cnf', 'mongo.yml', 'objects.ndjson', 'object.tmp']
      .map((file) => rm(join(directory, file), { force: true })));
    await rmdir(directory).catch(() => undefined);
  }

  async publish(runId: string, engine: Engine, produce: ArchiveProducer) {
    const { file, format } = archiveFormats[engine];
    const staging = this.staging(runId);
    const destination = join(staging, file);
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await mkdir(staging, { mode: 0o700 });
    try {
      const { details, expectedBytes, expectedSha } = await produce(staging, destination);
      const { size } = await stat(destination);
      if (!size || (expectedBytes !== undefined && expectedBytes !== size)) throw new Error('archive_size_mismatch');
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(destination)) hash.update(chunk);
      const sha256 = hash.digest('hex');
      if (expectedSha && expectedSha !== sha256) throw new Error('archive_checksum_mismatch');
      const manifest = { runId, engine, format, formatVersion: 1, file, ...details, bytes: size, sha256, createdAt: new Date().toISOString() };
      await writeFile(join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
      await rename(staging, this.directory(runId));
      return manifest;
    } finally { await this.cleanStaging(runId); }
  }

  async readManifest(runId: string) {
    const directory = this.directory(runId);
    try {
      if (!(await lstat(directory)).isDirectory()) throw new Error('invalid_archive_directory');
      const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'));
      const archive = parseArchive(manifest);
      if (manifest.runId !== runId || (await stat(join(directory, archive.file))).size !== archive.bytes) return null;
      return { ...manifest, ...archive } as typeof archive & Record<string, unknown>;
    } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
  }

  async delete(runId: string, file: ArchiveFile) {
    const directory = this.directory(runId);
    try {
      if (!(await lstat(directory)).isDirectory()) throw new Error('invalid_archive_directory');
      for (const part of [file, 'manifest.json']) await rm(join(directory, part), { force: true });
      await rmdir(directory).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOTEMPTY' && error.code !== 'ENOENT') throw error;
      });
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    return { deleted: true };
  }
}
