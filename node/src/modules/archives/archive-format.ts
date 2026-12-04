import { apiError } from '../../common/protocol.ts';
import { parseArchive as parse } from '@safekeep/engine/parse-archive.js';
export * from '@safekeep/engine/archive-format.js';

export function parseArchive(input: unknown) {
  try { return parse(input); }
  catch { throw apiError(400, 'invalid_archive'); }
}
