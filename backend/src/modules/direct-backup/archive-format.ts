import { ApiError } from '../../common/http.ts';
import { parseArchive as parse } from '@safekeep/engine/parse-archive.js';
export * from '@safekeep/engine/archive-format.js';

export function parseArchive(input: unknown) {
  try { return parse(input); }
  catch { throw new ApiError(400, 'invalid_archive'); }
}
