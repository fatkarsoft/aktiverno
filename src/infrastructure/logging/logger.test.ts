import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from './logger';

function capture() {
  const lines: Record<string, unknown>[] = [];
  const destination = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(JSON.parse(chunk.toString()));
      callback();
    },
  });
  return { lines, logger: createLogger({ level: 'info', destination }) };
}

describe('logger', () => {
  it('writes structured JSON with level label and service', () => {
    const { lines, logger } = capture();
    logger.info({ event: 'test.event' }, 'hello');
    expect(lines[0]).toMatchObject({ level: 'info', service: 'aktiverno', event: 'test.event', msg: 'hello' });
  });

  it('keeps the type and stack but not the message of database and mail errors', () => {
    const { lines, logger } = capture();
    class PrismaClientValidationError extends Error {
      override name = 'PrismaClientValidationError';
    }
    const smtp = Object.assign(new Error('Recipient rejected: ayse@example.com'), {
      code: 'EENVELOPE',
      command: 'RCPT TO',
      responseCode: 550,
    });
    logger.error({ err: new PrismaClientValidationError('where: { leadGuestPhone: "+905551112233" }') }, 'db');
    logger.error({ err: smtp }, 'mail');
    logger.error({ err: new Error('plain failure') }, 'other');
    const text = JSON.stringify(lines);
    expect(text).not.toContain('+905551112233');
    expect(text).not.toContain('ayse@example.com');
    expect(lines[0]).toMatchObject({ err: { type: 'PrismaClientValidationError' } });
    expect(lines[1]).toMatchObject({ err: { code: 'EENVELOPE', responseCode: 550 } });
    expect(lines[2]).toMatchObject({ err: { message: 'plain failure' } });
  });

  it('redacts credentials and personal data', () => {
    const { lines, logger } = capture();
    logger.info({
      password: 'p@ss',
      user: { email: 'ayse@example.com', phone: '+905551112233', token: 't0k' },
      booking: { leadGuestName: 'Ayşe Yılmaz', reference: 'AKT-7K3M9Q' },
      req: { headers: { authorization: 'Bearer abc', cookie: 'session=xyz' } },
    });
    const text = JSON.stringify(lines[0]);
    for (const secret of ['p@ss', 'ayse@example.com', '+905551112233', 't0k', 'Ayşe', 'Bearer abc', 'session=xyz']) {
      expect(text).not.toContain(secret);
    }
    expect(text).toContain('AKT-7K3M9Q');
  });

  it.each(['password', 'token', 'accessToken', 'refreshToken', 'apiKey', 'secret'])(
    'redacts %s at the top level and one level deep',
    (key) => {
      const { lines, logger } = capture();
      logger.info({ [key]: 'top-level-value', nested: { [key]: 'nested-value' } });
      const text = JSON.stringify(lines[0]);
      expect(text).not.toContain('top-level-value');
      expect(text).not.toContain('nested-value');
    },
  );
});
