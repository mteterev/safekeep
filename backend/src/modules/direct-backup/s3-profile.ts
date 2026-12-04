import { ApiError } from '../../common/http.ts';
import { parseProfile as parse, type S3Profile } from '@safekeep/engine/s3-profile.js';
export type { S3Profile, Target } from '@safekeep/engine/s3-profile.js';

export function parseProfile(value: unknown): S3Profile {
  try { return parse(value); }
  catch (error) { throw new ApiError(400, error instanceof Error ? error.message : 'invalid_s3_profile'); }
}
