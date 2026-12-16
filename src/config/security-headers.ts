/**
 * HTTP security headers for every response (SPR-013-T006, SECURITY.md §4; ASVS 14.4). Used by next.config.ts.
 *
 * The Content-Security-Policy limits what a page may load and who may frame it. Scripts still allow 'unsafe-inline'
 * because Next.js inlines its bootstrap scripts; a nonce-based policy (proxy-generated nonce, dynamic rendering) is a
 * follow-up (docs/security/SECURITY_REVIEW_2026-12.md, R-03). Development adds 'unsafe-eval' for React refresh.
 */
export type SecurityHeaderOptions = {
  production: boolean;
  /** Pubb WebSocket host the browser connects to (ADR-0010); `NEXT_PUBLIC_PUBB_WS_HOST`, default wss://ws.pubb.io. */
  realtimeHost?: string;
};

export function contentSecurityPolicy({ production, realtimeHost }: SecurityHeaderOptions): string {
  const realtime = realtimeOrigin(realtimeHost);
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", "'unsafe-inline'", ...(production ? [] : ["'unsafe-eval'"])],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", ...(realtime ? [realtime] : [])],
    'frame-ancestors': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'object-src': ["'none'"],
    'manifest-src': ["'self'"],
    'worker-src': ["'self'", 'blob:'],
  };
  const policy = Object.entries(directives).map(([name, values]) => `${name} ${values.join(' ')}`);
  if (production) policy.push('upgrade-insecure-requests');
  return policy.join('; ');
}

/** Only a wss:// (or, outside production, ws://) origin is accepted; anything else leaves realtime out of the policy. */
function realtimeOrigin(host: string | undefined): string | null {
  try {
    const url = new URL(host || 'wss://ws.pubb.io');
    return url.protocol === 'wss:' || url.protocol === 'ws:' ? url.origin : null;
  } catch {
    return null;
  }
}

export function securityHeaders(options: SecurityHeaderOptions): { key: string; value: string }[] {
  return [
    { key: 'Content-Security-Policy', value: contentSecurityPolicy(options) },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    },
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
    // HTTPS only in production (TLS at the reverse proxy, DEPLOYMENT.md); no preload until the domain is final.
    ...(options.production ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] : []),
  ];
}
