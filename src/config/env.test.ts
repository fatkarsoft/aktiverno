import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetServerEnvForTests, serverEnv } from './env';

afterEach(() => {
  vi.unstubAllEnvs();
  resetServerEnvForTests();
});

describe('serverEnv', () => {
  it('parses a valid environment with defaults', () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://user:pw@localhost:5432/aktiverno');
    vi.stubEnv('LOG_LEVEL', 'warn');
    vi.stubEnv('NODE_ENV', 'test');
    resetServerEnvForTests();
    const env = serverEnv();
    expect(env.DATABASE_URL).toContain('localhost');
    expect(env.NODE_ENV).toBe('test');
    expect(env.LOG_LEVEL).toBe('warn');
    expect(env.REDIS_URL).toBeUndefined();
  });

  it('treats empty optional values as unset', () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://user:pw@localhost:5432/aktiverno');
    vi.stubEnv('REDIS_URL', '');
    resetServerEnvForTests();
    expect(serverEnv().REDIS_URL).toBeUndefined();
  });

  it('reports invalid variable names without leaking values', () => {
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
