import { describe, expect, it } from 'vitest';
import { appOrigins, isNativeAppOrigin, nativeAppOrigins } from './origins';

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

describe('native app origins (ADR-0017)', () => {
  it('trusts the app scheme everywhere and Expo Go only outside production', () => {
    expect(nativeAppOrigins(true)).toEqual(['aktiverno://']);
    expect(nativeAppOrigins(false)).toEqual(['aktiverno://', 'exp://']);
  });

  it('accepts only those schemes', () => {
    expect(isNativeAppOrigin('aktiverno://', true)).toBe(true);
    expect(isNativeAppOrigin('exp://192.168.1.5:8081', false)).toBe(true);
    expect(isNativeAppOrigin('exp://192.168.1.5:8081', true)).toBe(false);
    expect(isNativeAppOrigin('https://evil.example', false)).toBe(false);
    expect(isNativeAppOrigin('evil://aktiverno://', false)).toBe(false);
    expect(isNativeAppOrigin('aktiverno://\nx', true)).toBe(false);
  });
});
