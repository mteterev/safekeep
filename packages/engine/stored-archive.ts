import type { Archive, ArchiveFile } from './archive-format.ts';

type Manifest = { file: string; sha256: string; bytes: number };

export function archiveMatches(local: Manifest | null | undefined, archive: Archive) {
  return local?.file === archive.file && local.sha256 === archive.sha256 && local.bytes === archive.bytes;
}

export async function applyStoredArchive(input: {
  action: 'delete_local' | 'upload' | 'expire';
  archive: Archive;
  readManifest: () => Promise<Manifest | null>;
  directory: string;
  deleteLocal: (file: ArchiveFile) => Promise<unknown>;
  upload: (directory: string, archive: Archive) => Promise<unknown>;
  expire: (archive: Archive) => Promise<unknown>;
  missing: () => never;
}): Promise<{ deleted: true } | { uploaded: true }> {
  if (input.action === 'delete_local') {
    await input.deleteLocal(input.archive.file);
    return { deleted: true };
  }
  if (input.action === 'upload') {
    if (!archiveMatches(await input.readManifest(), input.archive)) input.missing();
    await input.upload(input.directory, input.archive);
    return { uploaded: true };
  }
  await input.expire(input.archive);
  return { deleted: true };
}
