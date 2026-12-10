import * as Linking from 'expo-linking';
import { authClient } from './auth-client';
import { apiBaseUrl } from './config';
import type { ApiResponses } from './api-responses';

export function readApi<Path extends keyof ApiResponses>(path: Path, query?: URLSearchParams, signal?: AbortSignal) {
  return api<ApiResponses[Path]>(path + (query ? '?' + query.toString() : ''), { signal });
}

/** RFC 9457 problem details as the server sends them; `reason` selects the message (same codes as the web). */
export type Problem = { status: number; title?: string; detail?: string; code?: string; reason?: string };

export type ApiResult<T> = { ok: true; data: T; serverTime?: number } | { ok: false; problem: Problem };

/**
 * Calls `/api/v1` with the stored session. Writes carry `expo-origin` (the app's own origin): the server accepts a
 * cookie-authenticated write without an `Origin` header only with this header, which a browser cannot send to another
 * site without a CORS preflight the server never allows (SECURITY.md §1).
 */
export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal; idempotencyKey?: string } = {},
): Promise<ApiResult<T>> {
  const method = init.method ?? 'GET';
  const headers: Record<string, string> = { accept: 'application/json' };
  const cookie = await authClient.getCookie();
  if (cookie) headers.cookie = cookie;
  if (init.idempotencyKey) headers['Idempotency-Key'] = init.idempotencyKey;
  if (method !== 'GET') headers['expo-origin'] = Linking.createURL('', { scheme: 'aktiverno' });
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  try {
    const response = await fetch(`${apiBaseUrl()}/api/v1${path}`, {
      method,
      signal: init.signal,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      credentials: 'omit', // the cookie travels in the header above
    });
    const body: unknown = response.status === 204 ? null : await response.json().catch(() => null);
    if (response.ok) return { ok: true, data: body as T, serverTime: Date.parse(response.headers.get('date') ?? '') };
    const problem: Problem = { ...(body as object), status: response.status };
    // Development aid: status and codes only, never bodies with personal data (AGENTS.md §7).
    if (__DEV__)
      console.warn(`[api] ${method} ${path} → ${problem.status} ${problem.code ?? ''} ${problem.reason ?? ''}`);
    // The session ended on the server (signed out elsewhere, expired, account blocked): refresh it so the app returns
    // to the sign-in screen instead of showing errors.
    if (response.status === 401) authClient.$store.notify('$sessionSignal');
    return { ok: false, problem };
  } catch (error) {
    if (__DEV__ && !init.signal?.aborted) console.warn(`[api] ${method} ${path} → network error`, error);
    return { ok: false, problem: { status: 0, reason: 'NETWORK' } };
  }
}
