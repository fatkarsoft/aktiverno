import { z } from 'zod';

/**
 * Server environment, validated once and lazily (so `next build` does not need runtime secrets).
 * Never import this module from client components.
 */
// Empty values in env files (`REDIS_URL=`) mean "not set".
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  REDIS_URL: optional(z.url({ protocol: /^rediss?$/ })),
});

export type ServerEnv = z.infer<typeof envSchema>;

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  if (!cached) {
    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
      // List variable names only; values may be secrets.
      const names = [...new Set(parsed.error.issues.map((issue) => issue.path.join('.')))].join(', ');
      throw new Error(`Invalid server environment: ${names}`);
    }
    cached = parsed.data;
  }
  return cached;
}

/** Test helper: forget the cached environment. */
export function resetServerEnvForTests(): void {
  cached = undefined;
}
