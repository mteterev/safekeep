import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export const stateDirectory = resolve(existsSync('/state') ? '/state' : resolve(import.meta.dirname, '../../state'));
export const databasePath = resolve(stateDirectory, 'panel.sqlite');
export const databaseUrl = `file:${databasePath.replaceAll('\\', '/')}`;
