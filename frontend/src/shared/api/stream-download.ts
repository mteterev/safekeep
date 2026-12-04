const origin = process.env.PANEL_API_ORIGIN ?? 'http://127.0.0.1:8787';

export async function streamDownload(request: Request) {
  const headers = new Headers();
  for (const key of ['cookie', 'range', 'if-range']) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  const url = new URL(origin);
  const requested = new URL(request.url);
  url.pathname = requested.pathname;
  url.search = requested.search;
  try {
    const result = await fetch(url, {
      headers, cache: 'no-store', method: request.method, signal: request.signal, redirect: 'manual',
    });
    const output = new Headers({ 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' });
    for (const name of ['accept-ranges', 'last-modified', 'content-length', 'content-range', 'content-type', 'content-disposition']) {
      const value = result.headers.get(name);
      if (value) output.set(name, value);
    }
    return new Response(result.body, { status: result.status, headers: output });
  } catch { return Response.json({ error: 'Панель не смогла начать скачивание' }, { status: 502 }); }
}
