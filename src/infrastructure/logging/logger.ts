import pino, { type Logger } from 'pino';

/**
 * Structured JSON logger (TD-021). Personal data, credentials and tokens are redacted
 * (AGENTS.md §7, docs/SECURITY.md §3). Add new sensitive keys here rather than at call sites.
 */
export const REDACTED_PATHS = [
  'password',
  'token',
  'accessToken',
  'refreshToken',
  'apiKey',
  'secret',
  'authorization',
  'cookie',
  'email',
  'phone',
  '*.password',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.secret',
  '*.apiKey',
  '*.authorization',
  '*.cookie',
  '*.email',
  '*.phone',
  '*.leadGuestName',
  '*.leadGuestPhone',
  '*.leadGuestEmail',
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
];

export function createLogger(options: { level?: string; destination?: pino.DestinationStream } = {}): Logger {
  return pino(
    {
      level: options.level ?? process.env.LOG_LEVEL ?? 'info',
      base: { service: 'aktiverno' },
      redact: { paths: REDACTED_PATHS, censor: '[REDACTED]' },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
    },
    options.destination,
  );
}

export const logger: Logger = createLogger();

/** Logger bound to one request; organization ID is added once tenancy exists (Sprint 3). */
export const requestLogger = (requestId: string): Logger => logger.child({ requestId });
