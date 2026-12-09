import { describe, expect, it } from 'vitest';
import { appOrigins } from './origins';

describe('appOrigins', () => {
  it('trusts only the configured origin in production', () => {
    expect(appOrigins('https://app.aktiverno.com/', true)).toEqual(['https://app.aktiverno.com']);
  });

  it('also trusts the local dev server in development (tunnel in BETTER_AUTH_URL)', () => {
    expect(appOrigins('https://x.trycloudflare.com', false)).toEqual([
      'https://x.trycloudflare.com',
      'http://localhost:3030',
      'http://127.0.0.1:3030',
    ]);
    expect(appOrigins('http://localhost:3030', false)).toEqual(['http://localhost:3030', 'http://127.0.0.1:3030']);
  });
});
