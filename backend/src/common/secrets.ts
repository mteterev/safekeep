import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { stateDirectory } from '../database/location.ts';

function loadKey(requireExisting = false) {
  const path = existsSync('/keys') ? '/keys/panel.key' : resolve(stateDirectory, 'panel.key');
  if (requireExisting && !existsSync(path)) throw new Error('Panel master key is missing. Restore it with the SQLite database.');
  mkdirSync(dirname(path), { recursive: true });
  try { writeFileSync(path, randomBytes(32), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  const key = readFileSync(path);
  if (key.length !== 32) throw new Error('Invalid panel master key');
  return key;
}

let key: Buffer | undefined;

export function initializeSecrets(requireExisting: boolean) { key = loadKey(requireExisting); }

export function encryptSecret(value: string, scope: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key ??= loadKey(), iv).setAAD(Buffer.from(scope));
  const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

export function decryptSecret(value: string, scope: string) {
  const data = Buffer.from(value, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key ??= loadKey(), data.subarray(0, 12))
    .setAAD(Buffer.from(scope)).setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
}
