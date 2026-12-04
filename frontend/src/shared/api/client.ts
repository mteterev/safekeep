export const sessionEnded = 'safekeep:session-ended';

export class ApiFailure extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function api<T>(path: string, body?: object, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const result = await fetch(path, {
    method, cache: 'no-store',
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!result.ok) {
    const problem = await result.json().catch(() => ({}));
    if (result.status === 401 && path !== '/api/session') window.dispatchEvent(new Event(sessionEnded));
    throw new ApiFailure(problem.error || 'Запрос не выполнен', result.status);
  }
  return result.json() as Promise<T>;
}

export const errorText = (error: unknown) => error instanceof Error ? error.message : 'Запрос не выполнен';
