export class SignedOut extends Error {}

// What the server says about this visitor. It decides what to show; the server decides what is allowed.
export type Session = { owner: boolean; accounts?: boolean; user?: string; role?: string; permissions?: string[] };

// GET for the owner screens. A 401 means the session ended.
export async function ownerGet<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, cache: 'no-store' });
  if (res.status === 401) throw new SignedOut();
  const body = await res.json();
  if (!res.ok || body.error) throw new Error(body.error || String(res.status));
  return body as T;
}

export async function postJson(url: string, body?: unknown) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { ok: res.ok, status: res.status, data: await res.json() };
}
