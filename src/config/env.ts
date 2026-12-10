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
  /** Better Auth signing/encryption secret; at least 32 characters (docs/SECURITY.md §5). */
  BETTER_AUTH_SECRET: z.string().min(32),
  /** Public origin of the app, e.g. https://app.aktiverno.com (used for links and trusted origins). */
  BETTER_AUTH_URL: z.url({ protocol: /^https?$/ }),
  /** SMTP connection URL for transactional email (Mailpit locally: smtp://127.0.0.1:1025). */
  SMTP_URL: z.url({ protocol: /^smtps?$/ }),
  EMAIL_FROM: z.string().min(3),
  /**
   * Pubb realtime (ADR-0010). Without PUBB_APP_SECRET realtime is off: nothing is published, channel auth answers 503
   * and the UI falls back to polling. The secret is server-only — never expose it in NEXT_PUBLIC_* variables.
   */
  PUBB_APP_ID: optional(z.string().min(1)),
  PUBB_APP_SECRET: optional(z.string().min(1)),
  PUBB_API_HOST: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.url({ protocol: /^https?$/ }).default('https://api.pubb.io'),
  ),
  /**
   * Expo push service (ADR-0017). Optional: only needed when "enhanced push security" is turned on for the Expo
   * project. Server-only — never in NEXT_PUBLIC_* variables or the app.
   */
  EXPO_ACCESS_TOKEN: optional(z.string().min(1)),
  /** Public app key; also the prefix of channel signatures. */
  NEXT_PUBLIC_PUBB_APP_KEY: optional(z.string().min(1)),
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
