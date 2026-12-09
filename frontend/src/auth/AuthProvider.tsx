import type { Session } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import type { Profile, UserRole } from '@/lib/types';

type AuthState = {
  /** True until the stored session has been read. */
  initialising: boolean;
  session: Session | null;
  profile: Profile | null;
  profileError: unknown;
  profileLoading: boolean;
  signOut: () => Promise<void>;
  /** Password-recovery or invite links land here; the user must set a password. */
  recovery: boolean;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [initialising, setInitialising] = useState(true);
  const [recovery, setRecovery] = useState(false);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setInitialising(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      if (event === 'SIGNED_OUT') {
        setRecovery(false);
        queryClient.clear();
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [queryClient]);

  const userId = session?.user.id ?? null;
  const profileQuery = useQuery({
    queryKey: ['me', userId],
    queryFn: () => api.get<Profile>('/me'),
    enabled: !!userId,
    staleTime: 60_000,
    retry: false,
  });

  const value = useMemo<AuthState>(
    () => ({
      initialising,
      session,
      profile: userId ? (profileQuery.data ?? null) : null,
      profileError: profileQuery.error,
      profileLoading: !!userId && profileQuery.isPending,
      recovery,
      signOut: async () => {
        await supabase.auth.signOut();
      },
    }),
    [initialising, session, userId, profileQuery.data, profileQuery.error, profileQuery.isPending, recovery]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** The signed-in profile; only call inside routes guarded by RequireAuth. */
export function useProfile(): Profile {
  const { profile } = useAuth();
  if (!profile) throw new Error('useProfile used outside an authenticated route');
  return profile;
}

export function isApprover(p: Profile): boolean {
  return p.canApprove && (p.role === 'admin' || p.role === 'officer');
}

export function hasRole(p: Profile | null, roles: readonly UserRole[]): boolean {
  return !!p && roles.includes(p.role);
}
