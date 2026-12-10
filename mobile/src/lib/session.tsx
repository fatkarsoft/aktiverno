import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { readApi, type Problem } from './api';
import { authClient } from './auth-client';
import { unregisterPush } from './push';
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
  /** Identifies the current sign-in (changes when another user signs in on this phone). */
  sessionId: string | null;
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
    const result = await readApi('/me');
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

  // The local session is cleared even when the server cannot be reached (the Expo client drops the stored cookie
  // before the request); the signed-in layout then returns to the sign-in screen.
  const signOut = useCallback(async () => {
    await unregisterPush(); // while the session still exists
    try {
      const result = await authClient.signOut();
      if (result.error && __DEV__) console.warn(`[auth] sign-out → ${result.error.status} ${result.error.code ?? ''}`);
    } catch (error) {
      if (__DEV__) console.warn('[auth] sign-out failed', error);
    }
    setMe(null);
    setProblem(null);
  }, []);

  const loading = session.isPending || (signedIn && !me && !problem) || loadingMe;
  return (
    <SessionContext.Provider
      value={{ signedIn, loading, me, problem, sessionId: session.data?.session.id ?? null, reload, signOut }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionState {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession outside SessionProvider');
  return value;
}
