import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { repo } from '@/data';
import type { SessionUser } from '@/data/types';

interface AuthState {
  user: SessionUser | null;
  loading: boolean;
  recovery: boolean; // arrived via password-recovery link
}

const AuthContext = React.createContext<AuthState>({ user: null, loading: true, recovery: false });

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = React.useState<AuthState>({ user: null, loading: true, recovery: false });
  const qc = useQueryClient();

  React.useEffect(() => {
    let alive = true;
    repo.getUser().then((user) => alive && setState((s) => ({ ...s, user, loading: false }))).catch(() => alive && setState((s) => ({ ...s, loading: false })));
    const off = repo.onAuthChange((user, event) => {
      setState((s) => {
        if (s.user?.id !== user?.id) qc.clear(); // never show one user's cached data to another
        return { user, loading: false, recovery: event === 'PASSWORD_RECOVERY' ? true : s.recovery };
      });
    });
    return () => { alive = false; off(); };
  }, [qc]);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export const useAuth = () => React.useContext(AuthContext);
