export const dynamic = 'force-dynamic';

/** Liveness: the process is up and serving requests. No dependencies are checked. */
export function GET(): Response {
  return Response.json({ status: 'ok' }, { headers: { 'cache-control': 'no-store' } });
}
