export type S3Profile = {
  endpoint: string; region: string; bucket: string; prefix: string; pathStyle: boolean; accessKey: string; secretKey: string;
};
export type Target = { id: string; profile: S3Profile; s3Path?: unknown };

const setting = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= limit && !/[\x00-\x1f\x7f]/.test(value);

export function parseProfile(value: unknown): S3Profile {
  if (!value || typeof value !== 'object') throw new Error('invalid_s3_profile');
  const { endpoint, region, bucket, prefix, pathStyle, accessKey, secretKey } = value as Partial<S3Profile>;
  if (!setting(endpoint, 400) || !setting(region, 100) || !setting(bucket, 255) || typeof prefix !== 'string' || prefix.length > 500 ||
      /[\x00-\x1f\x7f\\]/.test(prefix) || prefix.split('/').some((part) => ['.', '..'].includes(part)) ||
      typeof pathStyle !== 'boolean' || !setting(accessKey, 512) || !setting(secretKey, 512)) throw new Error('invalid_s3_profile');
  try {
    const url = new URL(endpoint);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error();
    return { endpoint: url.origin, region, bucket, prefix: prefix.replace(/^\/+|\/+$/g, ''), pathStyle, accessKey, secretKey };
  } catch { throw new Error('invalid_s3_endpoint'); }
}
