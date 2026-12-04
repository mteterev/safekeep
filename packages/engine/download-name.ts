const suffixOf = (storedFile: string) => storedFile === 'manifest.json' ? '.manifest.json' : storedFile.startsWith('backup.') ? storedFile.slice('backup'.length) : '';

function zonedStamp(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'longOffset',
  }).formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '';
  const hour = pick('hour') === '24' ? '00' : pick('hour');
  const match = /GMT([+-])(\d{2}):(\d{2})/.exec(pick('timeZoneName'));
  const zone = match ? `${match[1]}${match[2]}${match[3]}` : '+0000';
  return `${pick('year')}-${pick('month')}-${pick('day')}T${hour}-${pick('minute')}-${pick('second')}${zone}`;
}

export function archiveStamp(date: Date, timeZone: string) {
  try { return zonedStamp(date, timeZone); }
  catch { return date.toISOString().slice(0, 19).replaceAll(':', '-') + '+0000'; }
}

export function archiveSlug(value: string) {
  return Array.from(value.normalize('NFKC')).slice(0, 48).join('').replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[._-]+|[._-]+$/g, '') || 'backup';
}

export function namedArchivePath(jobName: string, jobId: string, runId: string, createdAt: Date, timeZone: string, namedFiles: boolean) {
  const name = archiveSlug(jobName);
  const timestamp = createdAt.toISOString().slice(0, 19).replaceAll(':', '-') + 'Z';
  const folder = `${name}-${jobId}/${timestamp}-${runId}`;
  return namedFiles ? `${folder}/${name}-${archiveStamp(createdAt, timeZone)}` : folder;
}

const stemPattern = /^[\p{L}\p{N}._-]{1,48}-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}[+-]\d{4}$/u;

export function s3ObjectName(s3Path: string | null | undefined, storedFile: string) {
  const stem = s3Path?.split('/')[2];
  if (!stem || s3Path?.split('/').length !== 3 || !stemPattern.test(stem)) return storedFile;
  if (storedFile === 'manifest.json') return `${stem}.manifest.json`;
  const suffix = suffixOf(storedFile);
  return suffix ? `${stem}${suffix}` : storedFile;
}

export function downloadFilename(jobName: string, createdAt: Date, timeZone: string, storedFile: string) {
  const suffix = suffixOf(storedFile);
  if (!suffix) return storedFile;
  const slug = archiveSlug(jobName);
  try { return `${slug}-${zonedStamp(createdAt, timeZone)}${suffix}`; }
  catch { return `${slug}-${createdAt.toISOString().slice(0, 19).replaceAll(':', '-')}+0000${suffix}`; }
}

export function acceptedDownloadName(value: unknown, storedFile: string) {
  const suffix = suffixOf(storedFile);
  if (typeof value !== 'string' || !suffix || value.length > 180 || !value.endsWith(suffix)) return storedFile;
  const stem = value.slice(0, -suffix.length);
  return /^[\p{L}\p{N}._-]{1,48}-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}[+-]\d{4}$/u.test(stem) ? value : storedFile;
}

export function contentDisposition(filename: string) {
  const ascii = filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
