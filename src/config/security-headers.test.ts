import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, securityHeaders } from './security-headers';

describe('security headers', () => {
  it('forbids framing and foreign scripts, and allows the realtime socket', () => {
    const csp = contentSecurityPolicy({ production: true, realtimeHost: 'wss://ws.pubb.io' });
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("connect-src 'self' wss://ws.pubb.io");
    expect(csp).toContain("script-src 'self' 'unsafe-inline';");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).toContain('upgrade-insecure-requests');
  });

  it('allows eval only in development and ignores a realtime host that is not a socket', () => {
    expect(contentSecurityPolicy({ production: false })).toContain("'unsafe-eval'");
    expect(contentSecurityPolicy({ production: false })).toContain('wss://ws.pubb.io');
    expect(contentSecurityPolicy({ production: true, realtimeHost: 'https://evil.example' })).toContain(
      "connect-src 'self';",
    );
  });

  it('sends HSTS only in production', () => {
    const keys = (production: boolean) => securityHeaders({ production }).map((h) => h.key);
    expect(keys(true)).toContain('Strict-Transport-Security');
    expect(keys(false)).not.toContain('Strict-Transport-Security');
    expect(keys(false)).toEqual(
      expect.arrayContaining([
        'Content-Security-Policy',
        'X-Content-Type-Options',
        'X-Frame-Options',
        'Referrer-Policy',
      ]),
    );
  });
});
