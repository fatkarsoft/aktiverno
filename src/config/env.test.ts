import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetServerEnvForTests, serverEnv } from './env';

const required = {
  DATABASE_URL: 'postgresql://user:pw@localhost:5432/aktiverno',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  BETTER_AUTH_URL: 'http://localhost:3000',
  SMTP_URL: 'smtp://127.0.0.1:1025',
  EMAIL_FROM: 'Aktiverno <no-reply@example.com>',
};
const stubRequired = () => Object.entries(required).forEach(([key, value]) => vi.stubEnv(key, value));

afterEach(() => {
  vi.unstubAllEnvs();
  resetServerEnvForTests();
});

describe('serverEnv', () => {
  it('parses a valid environment with defaults', () => {
    stubRequired();
    vi.stubEnv('LOG_LEVEL', 'warn');
    vi.stubEnv('NODE_ENV', 'test');
    resetServerEnvForTests();
    const env = serverEnv();
    expect(env.DATABASE_URL).toContain('localhost');
    expect(env.NODE_ENV).toBe('test');
    expect(env.LOG_LEVEL).toBe('warn');
    expect(env.REDIS_URL).toBeUndefined();
  });

  it('rejects a short auth secret', () => {
    stubRequired();
    vi.stubEnv('BETTER_AUTH_SECRET', 'short');
    resetServerEnvForTests();
    expect(() => serverEnv()).toThrow('Invalid server environment: BETTER_AUTH_SECRET');
  });

  it('treats empty optional values as unset', () => {
    stubRequired();
    vi.stubEnv('REDIS_URL', '');
    resetServerEnvForTests();
    expect(serverEnv().REDIS_URL).toBeUndefined();
  });

  it('reports invalid variable names without leaking values', () => {
    stubRequired();
    vi.stubEnv('DATABASE_URL', 'mysql://user:topsecret@localhost/db');
    resetServerEnvForTests();
    expect(() => serverEnv()).toThrow('Invalid server environment: DATABASE_URL');
    try {
      serverEnv();
    } catch (error) {
      expect(String(error)).not.toContain('topsecret');
    }
  });
});
