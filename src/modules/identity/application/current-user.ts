import { serverEnv } from '@/config/env';
import { appOrigins, isNativeAppOrigin } from '@/infrastructure/authentication/origins';
import { auth } from '@/infrastructure/authentication/auth';
import { AppError } from '@/shared/errors';
import type { RequestContext } from '@/shared/request-context';
import { requestIdFrom } from '@/shared/request-id';

/** The signed-in user as exposed to other modules and the API (no credentials, no session token). */
export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  isPlatformAdmin: boolean;
};

/**
 * Request context of an authenticated request. `activeOrganizationId` is only the session's stored choice; the
 * organizations module validates membership before using it (`resolveOrganizationContext`).
 */
export type AuthenticatedContext = RequestContext & {
  user: CurrentUser;
  sessionActiveOrganizationId: string | null;
  /** The session of this request (set by `authenticate`; absent for contexts built outside a request, e.g. the seed). */
  sessionId?: string;
  headers: Headers;
};

/** Resolve the session from request headers (cookie or, later, bearer token). Null when anonymous. */
export async function getCurrentUser(headers: Headers): Promise<CurrentUser | null> {
  return (await getCurrentSession(headers))?.user ?? null;
}

/** The signed-in user plus the session's stored active organization (unvalidated). */
export async function getCurrentSession(
  headers: Headers,
): Promise<{ user: CurrentUser; activeOrganizationId: string | null; sessionId: string } | null> {
  const session = await auth().api.getSession({ headers });
  // Blocking revokes sessions; this also covers a request racing the revocation.
  if (!session || session.user.disabledAt) return null;
  return {
    user: toCurrentUser(session.user),
    activeOrganizationId: session.session.activeOrganizationId ?? null,
    sessionId: session.session.id,
  };
}

function toCurrentUser(user: {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  isPlatformAdmin?: boolean | null;
}): CurrentUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: user.emailVerified,
    isPlatformAdmin: user.isPlatformAdmin === true,
  };
}

/**
 * Build the server-side request context for a protected operation (AGENTS.md §7, step 1: identity).
 * Throws UNAUTHENTICATED when there is no valid session. Pass the route's `requestId` to keep one ID per request.
 */
export async function authenticate(
  request: Request,
  options: { requestId?: string } = {},
): Promise<AuthenticatedContext> {
  assertSameOriginForUnsafeMethod(request);
  const session = await getCurrentSession(request.headers);
  if (!session) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.');
  return {
    // Prefer the ID already resolved by the route wrapper so the whole request shares one ID.
    requestId: options.requestId ?? requestIdFrom(request.headers),
    locale: 'tr',
    user: session.user,
    sessionActiveOrganizationId: session.activeOrganizationId,
    sessionId: session.sessionId,
    headers: request.headers,
  };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie-authenticated `/api/v1` writes (SECURITY.md §1), in addition to SameSite=Lax cookies:
 * a state-changing request must come from the app's own origin (`Origin` header, or `Sec-Fetch-Site: same-origin`
 * when a browser omits Origin). Mirrors Better Auth's origin check for `/api/auth`.
 * The mobile app (ADR-0017) sends no `Origin`; it sends `expo-origin` with its own scheme. A browser page on another
 * site cannot add that custom header without a CORS preflight, which this server never allows.
 */
function assertSameOriginForUnsafeMethod(request: Request) {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return;
  const origin = request.headers.get('origin');
  const env = serverEnv();
  const production = env.NODE_ENV === 'production';
  const allowed = appOrigins(env.BETTER_AUTH_URL, production);
  if (origin) {
    if (allowed.includes(origin)) return;
  } else {
    if (request.headers.get('sec-fetch-site') === 'same-origin') return;
    const appOrigin = request.headers.get('expo-origin');
    if (appOrigin && isNativeAppOrigin(appOrigin, production)) return;
  }
  throw new AppError('FORBIDDEN', 'Cross-origin request rejected.', { extensions: { reason: 'INVALID_ORIGIN' } });
}
