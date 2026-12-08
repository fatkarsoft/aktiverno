import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getCurrentSession, type AuthenticatedContext } from '@/modules/identity';
import { listMemberships, resolveOrganizationContext } from '@/modules/organizations';
import { localeFromHeaders } from '@/shared/request-context';
import { requestIdFrom } from '@/shared/request-id';

/** Server-component view of the signed-in user and their (validated) active organization. */
export async function getWorkspace() {
  const requestHeaders = await headers();
  const session = await getCurrentSession(requestHeaders);
  if (!session) return null;
  const ctx: AuthenticatedContext = {
    requestId: requestIdFrom(requestHeaders),
    locale: localeFromHeaders(requestHeaders),
    user: session.user,
    sessionActiveOrganizationId: session.activeOrganizationId,
    headers: requestHeaders,
  };
  const [memberships, active] = await Promise.all([listMemberships(session.user.id), resolveOrganizationContext(ctx)]);
  return { user: session.user, memberships, active };
}

/** Pages of the organization workspace: session and an organization are required. */
export async function requireWorkspace() {
  const workspace = await getWorkspace();
  if (!workspace) redirect('/sign-in');
  if (!workspace.active) redirect('/onboarding');
  return { ...workspace, active: workspace.active };
}
