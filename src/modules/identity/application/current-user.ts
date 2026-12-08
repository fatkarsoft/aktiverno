import { auth } from '@/infrastructure/authentication/auth';
import { AppError } from '@/shared/errors';
import { resolveLocale, type RequestContext } from '@/shared/request-context';
import { requestIdFrom } from '@/shared/request-id';

/** The signed-in user as exposed to other modules and the API (no credentials, no session token). */
export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  isPlatformAdmin: boolean;
};

/** Request context of an authenticated request. Organization fields are added in Sprint 3. */
export type AuthenticatedContext = RequestContext & { user: CurrentUser };

/** Resolve the session from request headers (cookie or, later, bearer token). Null when anonymous. */
export async function getCurrentUser(headers: Headers): Promise<CurrentUser | null> {
  const session = await auth().api.getSession({ headers });
  if (!session) return null;
  const { user } = session;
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
  const user = await getCurrentUser(request.headers);
  if (!user) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.');
  return {
    // Prefer the ID already resolved by the route wrapper so the whole request shares one ID.
    requestId: options.requestId ?? requestIdFrom(request.headers),
    locale: resolveLocale(request.headers.get('accept-language')),
    user,
  };
}
