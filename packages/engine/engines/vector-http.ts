type Requester = ReturnType<typeof sourceHttp>;
export const segment = (name: string) => encodeURIComponent(name);

export function sourceHttp(base: string, headers: Record<string, string>, signal: AbortSignal) {
  async function request(path: string, init: RequestInit = {}) {
    const response = await fetch(`${base}${path}`, { ...init, headers: { ...headers, ...init.headers }, signal, redirect: 'error' });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`${init.method ?? 'GET'} ${path} — HTTP ${response.status}`);
    }
    return response;
  }
  return {
    request,
    async json<T>(path: string, body?: object): Promise<T> {
      return (await request(path, body === undefined ? undefined : {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })).json() as Promise<T>;
    },
  };
}

export function chromaApi(base: string, tenant: string, database: string, apiKey: string, signal: AbortSignal) {
  const path = `/api/v2/tenants/${segment(tenant)}/databases/${segment(database)}/collections`;
  return { path, http: sourceHttp(base, apiKey ? { 'x-chroma-token': apiKey } : {}, signal) };
}

export async function collectionCount(http: Requester, path: string) {
  const count = await http.json<number>(`${path}/count`);
  if (!Number.isSafeInteger(count) || count < 0) throw new Error('Chroma вернула некорректное количество записей');
  return count;
}
