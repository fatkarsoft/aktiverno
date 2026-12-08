'use client';

/** Minimal client for `/api/v1` JSON endpoints; returns the parsed body or the RFC 9457 problem. */
export type Problem = { status: number; code?: string; errors?: { pointer: string; code: string }[] };

export async function apiRequest<T>(
  path: string,
  init: { method: 'POST' | 'PUT' | 'PATCH' | 'GET' | 'DELETE'; body?: unknown; headers?: Record<string, string> },
): Promise<{ ok: true; data: T } | { ok: false; problem: Problem }> {
  const response = await fetch(path, {
    method: init.method,
    headers: { ...init.headers, ...(init.body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    credentials: 'same-origin',
  });
  const text = await response.text();
  const body: unknown = text ? JSON.parse(text) : null;
  if (response.ok) return { ok: true, data: body as T };
  return { ok: false, problem: { status: response.status, ...(body as object) } };
}

/** Field names with errors, from problem pointers like `/capabilities/0` → `capabilities`. */
export const invalidFields = (problem: Problem) =>
  new Set((problem.errors ?? []).map((error) => error.pointer.split('/')[1] ?? ''));
