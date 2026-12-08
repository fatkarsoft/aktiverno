import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError } from './errors';
import { fromZodError, problemResponse, problemSchema, toProblem, PROBLEM_CONTENT_TYPE } from './problem-details';

describe('toProblem', () => {
  it('maps an AppError to an RFC 9457 document with extensions', () => {
    const problem = toProblem(
      new AppError('CAPACITY_EXCEEDED', 'Only 2 seats are available for this session.', {
        extensions: { availableSeats: 2 },
      }),
      { instance: '/api/v1/bookings', requestId: 'req-12345678' },
    );
    expect(problem).toEqual({
      type: 'https://aktiverno.com/problems/capacity-exceeded',
      title: 'Not enough capacity',
      status: 409,
      detail: 'Only 2 seats are available for this session.',
      code: 'CAPACITY_EXCEEDED',
      instance: '/api/v1/bookings',
      requestId: 'req-12345678',
      availableSeats: 2,
    });
    expect(problemSchema.safeParse(problem).success).toBe(true);
  });

  it('does not let extensions override standard members', () => {
    const problem = toProblem(new AppError('NOT_FOUND', 'Missing.', { extensions: { status: 200, code: 'X' } }));
    expect(problem.status).toBe(404);
    expect(problem.code).toBe('NOT_FOUND');
  });

  it('hides internal details of unknown errors', () => {
    const problem = toProblem(new Error('connection string postgres://user:secret@db'));
    expect(problem.status).toBe(500);
    expect(problem.code).toBe('INTERNAL');
    expect(JSON.stringify(problem)).not.toContain('secret');
  });
});

describe('fromZodError', () => {
  it('converts issues to JSON Pointer field errors', () => {
    const schema = z.object({ participants: z.array(z.object({ quantity: z.number().int().positive() })) });
    const result = schema.safeParse({ participants: [{ quantity: 0 }] });
    if (result.success) throw new Error('expected failure');
    const error = fromZodError(result.error);
    expect(error.status).toBe(422);
    expect(error.errors[0]).toMatchObject({ pointer: '/participants/0/quantity', code: 'TOO_SMALL' });
  });

  it('uses the empty pointer for errors about the whole request', () => {
    const result = z.object({ name: z.string() }).safeParse(null);
    if (result.success) throw new Error('expected failure');
    expect(fromZodError(result.error).errors[0]?.pointer).toBe('');
  });

  it('escapes JSON Pointer special characters', () => {
    const result = z.object({ 'a/b~c': z.string() }).safeParse({});
    if (result.success) throw new Error('expected failure');
    expect(fromZodError(result.error).errors[0]?.pointer).toBe('/a~1b~0c');
  });
});

describe('problemResponse', () => {
  const problem = toProblem(new AppError('RATE_LIMITED', 'Slow down.'));

  it.each([
    ['a record', { 'retry-after': '5' }],
    ['a Headers instance', new Headers({ 'retry-after': '5' })],
    ['an array of pairs', [['retry-after', '5']] as [string, string][]],
  ])('keeps headers passed as %s and sets the problem content type', async (_kind, headers) => {
    const response = problemResponse(problem, headers);
    expect(response.status).toBe(429);
    expect(response.headers.get('content-type')).toBe(PROBLEM_CONTENT_TYPE);
    expect(response.headers.get('retry-after')).toBe('5');
    expect(await response.json()).toMatchObject({ code: 'RATE_LIMITED' });
  });

  it('always uses the problem content type', () => {
    const response = problemResponse(problem, { 'content-type': 'text/html' });
    expect(response.headers.get('content-type')).toBe(PROBLEM_CONTENT_TYPE);
  });
});
