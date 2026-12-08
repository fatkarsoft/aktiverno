import { toNextJsHandler } from 'better-auth/next-js';
import { auth } from '@/infrastructure/authentication/auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Better Auth endpoints under /api/auth/* (sign-up, sign-in, verification, password reset, session). */
export const GET = (request: Request) => toNextJsHandler(auth()).GET(request);
export const POST = (request: Request) => toNextJsHandler(auth()).POST(request);
