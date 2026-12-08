import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getCurrentSession, type AuthenticatedContext } from '@/modules/identity';
import { listMemberships, resolveOrganizationContext } from '@/modules/organizations';
import { localeFromHeaders } from '@/shared/request-context';
import { requestIdFrom } from '@/shared/request-id';

/** Authenticated context for server components (null when signed out). */
export async function getWorkspaceContext(): Promise<AuthenticatedContext | null> {
  const requestHeaders = await headers();
  const session = await getCurrentSession(requestHeaders);
  if (!session) return null;
  return {
    requestId: requestIdFrom(requestHeaders),
    locale: localeFromHeaders(requestHeaders),
    user: session.user,
    sessionActiveOrganizationId: session.activeOrganizationId,
    headers: requestHeaders,
  };
}

/** Server-component view of the signed-in user and their (validated) active organization. */
export async function getWorkspace() {
  const ctx = await getWorkspaceContext();
  if (!ctx) return null;
  const [memberships, active] = await Promise.all([listMemberships(ctx.user.id), resolveOrganizationContext(ctx)]);
  return { ctx, user: ctx.user, memberships, active };
}

/** Pages of the organization workspace: session and an organization are required. */
export async function requireWorkspace() {
  const workspace = await getWorkspace();
  if (!workspace) redirect('/sign-in');
  if (!workspace.active) redirect('/onboarding');
  return { ...workspace, active: workspace.active };
}
