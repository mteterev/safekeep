import { open } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { contentDisposition } from './download-name.ts';

type Request = { method: string; get(name: string): string | undefined };
type Response = {
  set(headers: Record<string, string>): Response;
  set(name: string, value: string): Response;
  status(code: number): Response;
  end(): void;
};
function parseRange(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2]) || size === 0) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return Number.isSafeInteger(start) && start <= end ? { start, end } : null;
}

export async function sendArchiveFile(path: string, filename: string, request: Request, response: Response, resumable = true) {
  const file = await open(path, 'r');
  try {
    const { size, mtime } = await file.stat();
    const modified = mtime.toUTCString();
    const requested = resumable ? request.get('range') : undefined;
    const validator = request.get('if-range');
    const range = requested && (!validator || validator === modified) ? parseRange(requested, size) : undefined;
    response.set({ 'Accept-Ranges': resumable ? 'bytes' : 'none', 'Last-Modified': modified, 'Cache-Control': 'private, no-store' });
    if (range === null) {
      response.set('Content-Range', `bytes */${size}`).status(416).end();
      return;
    }
    response.set({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': contentDisposition(filename),
      'Content-Length': String(range ? range.end - range.start + 1 : size),
    });
    if (range) response.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`).status(206);
    if (request.method === 'HEAD') { response.end(); return; }
    await (pipeline(file.createReadStream(range), response as never) as Promise<void>).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('Download stream failed', error.code);
    });
  } finally { await file.close(); }
}
