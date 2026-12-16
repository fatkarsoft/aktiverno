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

/**
 * Error serializer (SPR-013-T006, ASVS 7.1.1): messages of database and mail errors can carry the data that failed —
 * Prisma validation errors print the query arguments, SMTP errors the recipient address — so those keep their type,
 * code and stack frames but not their message. Other errors are serialized as pino does.
 */
const MESSAGE_WITH_DATA = /^PrismaClient|^Prisma/;
export function safeErrorSerializer(error: unknown) {
  const serialized = pino.stdSerializers.err(error as Error) as Record<string, unknown> | undefined;
  if (!serialized || typeof serialized !== 'object') return serialized;
  const type = String(serialized.type ?? '');
  const mail = typeof (error as { command?: unknown })?.command === 'string' || 'responseCode' in (serialized ?? {});
  if (!MESSAGE_WITH_DATA.test(type) && !mail) return serialized;
  const frames =
    typeof serialized.stack === 'string' ? serialized.stack.split('\n').filter((l) => l.trim().startsWith('at ')) : [];
  return {
    type,
    code: serialized.code,
    responseCode: serialized.responseCode,
    message: '[omitted: may contain request data]',
    stack: frames.join('\n'),
  };
}

export function createLogger(options: { level?: string; destination?: pino.DestinationStream } = {}): Logger {
  return pino(
    {
      level: options.level ?? process.env.LOG_LEVEL ?? 'info',
      base: { service: 'aktiverno' },
      redact: { paths: REDACTED_PATHS, censor: '[REDACTED]' },
      serializers: { err: safeErrorSerializer },
      timestamp: pino.stdTimeFunctions.isoTime,
      formatters: { level: (label) => ({ level: label }) },
    },
    options.destination,
  );
}

export const logger: Logger = createLogger();

/** Logger bound to one request; organization ID is added once tenancy exists (Sprint 3). */
export const requestLogger = (requestId: string): Logger => logger.child({ requestId });
