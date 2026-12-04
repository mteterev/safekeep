import { existsSync, statfsSync } from 'node:fs';
import { resolve } from 'node:path';
import { stateDirectory } from '../database/location.ts';

export function panelArchiveDirectory() {
  return existsSync('/backups') ? '/backups' : resolve(stateDirectory, 'backups');
}

export function panelDisk() {
  const directory = panelArchiveDirectory();
  const disk = statfsSync(existsSync(directory) ? directory : resolve(directory, '..'));
  return {
    totalBytes: disk.blocks * disk.bsize,
    availableBytes: disk.bavail * disk.bsize,
    measuredAt: new Date().toISOString(),
  };
}
