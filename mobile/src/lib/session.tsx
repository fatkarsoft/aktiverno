import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, type Problem } from './api';
import { authClient } from './auth-client';
import type { Me, Membership } from './types';

/** Where a signed-in user belongs (ADR-0017): same rules as the web's workspace redirect. */
export type Destination = 'provider' | 'agency' | 'web-only' | 'no-organization';

export function destinationOf(me: Me): Destination {
  const active = activeMembership(me);
  if (active) return active.kind === 'PROVIDER' ? 'provider' : 'agency';
  return me.user.isPlatformAdmin ? 'web-only' : 'no-organization';
}

export function activeMembership(me: Me): Membership | undefined {
  return me.memberships.find((m) => m.organizationId === me.activeOrganizationId);
}

type SessionState = {
  signedIn: boolean;
  loading: boolean;
  me: Me | null;
  problem: Problem | null;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<SessionState | null>(null);

/** The Better Auth session plus `/me` (organization, kind, permissions), loaded once per sign-in. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const session = authClient.useSession();
  const [me, setMe] = useState<Me | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [loadingMe, setLoadingMe] = useState(false);
  const signedIn = !!session.data;

  const reload = useCallback(async () => {
    setLoadingMe(true);
    const result = await api<Me>('/me');
    setLoadingMe(false);
    if (result.ok) {
      setMe(result.data);
      setProblem(null);
    } else setProblem(result.problem);
  }, []);

  useEffect(() => {
    if (signedIn) void reload();
    else setMe(null);
  }, [signedIn, reload]);

  const signOut = useCallback(async () => {
    await authClient.signOut();
    setMe(null);
  }, []);

  const loading = session.isPending || (signedIn && !me && !problem) || loadingMe;
  return (
    <SessionContext.Provider value={{ signedIn, loading, me, problem, reload, signOut }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionState {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession outside SessionProvider');
  return value;
}
