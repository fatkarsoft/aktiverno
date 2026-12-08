import { uuidv7 } from './ids';

const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,128}$/;

/** Reuse an incoming `x-request-id` when it is safe to log; otherwise create a new one. */
export function requestIdFrom(headers: Headers): string {
  const incoming = headers.get('x-request-id');
  return incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : uuidv7();
}
