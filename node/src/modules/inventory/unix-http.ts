import { request, type IncomingMessage, type ServerResponse } from 'node:http';

export function json(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

export function socketRequest(socketPath: string, path: string, options: {
  body?: object; signal?: AbortSignal;
} = {}): Promise<IncomingMessage> {
  const body = options.body === undefined ? undefined : Buffer.from(JSON.stringify(options.body));
  return new Promise((resolve, reject) => {
    const call = request({
      socketPath, path, method: body ? 'POST' : 'GET', signal: options.signal ?? AbortSignal.timeout(5000),
      headers: body ? { 'Content-Type': 'application/json', 'Content-Length': body.length } : undefined,
    }, (response) => {
      response.on('error', reject);
      resolve(response);
    });
    call.on('error', reject);
    call.end(body);
  });
}

export async function streamJson(stream: IncomingMessage, limit = 8 * 1024 * 1024): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new Error('Socket HTTP body is too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function readSocketJson(socketPath: string, path: string): Promise<unknown> {
  const response = await socketRequest(socketPath, path);
  if (response.statusCode !== 200) {
    response.resume();
    throw new Error(`Socket HTTP status ${response.statusCode}`);
  }
  return streamJson(response);
}
