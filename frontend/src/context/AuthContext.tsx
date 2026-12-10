import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { AuthState, Employee, Company } from '@/types';

export interface AuthContextValue extends AuthState {
  signIn: (email: string, password: string) => Promise<any>;
  signOut: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<any>;
  switchCompany: (companyId: string) => Promise<void>;
  loadSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    employee: null,
    company: null,
    companyId: null,
    isPlatformOwner: false,
    mustChangePassword: false,
    permissions: [],
    isAuthenticated: false,
    isLoading: true,
  });

  const loadSession = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user) {
      await loadProfile(session.user);
    } else {
      setState((s) => ({ ...s, isAuthenticated: false, isLoading: false }));
    }
  }, []);

  const loadProfile = async (user: any) => {
    try {
      // Use direct endpoints instead
      const token = (await supabase.auth.getSession()).data.session?.access_token;
      if (!token) {
        setState((s) => ({ ...s, isAuthenticated: false, isLoading: false }));
        return;
      }

      const res = await fetch(`${import.meta.env.VITE_API_URL || '/api'}/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setState((s) => ({ ...s, isAuthenticated: false, isLoading: false }));
        return;
      }
      const data = await res.json();
      setState({
        user: data.user || user,
        employee: data.employee || null,
        company: data.company || null,
        companyId: data.companyId || null,
        isPlatformOwner: data.isPlatformOwner === true,
        mustChangePassword: data.mustChangePassword === true,
        permissions: data.permissions || [],
        isAuthenticated: true,
        isLoading: false,
      });
    } catch (err) {
      console.error('Auth load error:', err);
      setState((s) => ({ ...s, isAuthenticated: false, isLoading: false }));
    }
  };

  useEffect(() => {
    loadSession();
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        if (session?.user) loadProfile(session.user);
      } else if (event === 'SIGNED_OUT') {
        setState({
          user: null, employee: null, company: null, companyId: null,
          isPlatformOwner: false, mustChangePassword: false, permissions: [],
          isAuthenticated: false, isLoading: false,
        });
      }
    });
    return () => sub?.subscription?.unsubscribe?.();
  }, [loadSession, loadProfile]);

  const signIn = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    if (data.user) await loadProfile(data.user);
    return data;
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setState({
      user: null, employee: null, company: null, companyId: null,
      isPlatformOwner: false, mustChangePassword: false, permissions: [],
      isAuthenticated: false, isLoading: false,
    });
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    const token = (await supabase.auth.getSession()).data.session?.access_token;
    const res = await fetch(`${import.meta.env.VITE_API_URL || '/api'}/auth/change-password`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    if (!res.ok) throw new Error('Failed to change password');
    const data = await res.json();
    setState((s) => ({ ...s, mustChangePassword: false }));
    return data;
  };

  const switchCompany = async (companyId: string) => {
    const token = (await supabase.auth.getSession()).data.session?.access_token;
    const res = await fetch(`${import.meta.env.VITE_API_URL || '/api'}/auth/me`, {
      headers: {
        'Authorization': `Bearer ${token}`,
        'X-Company-Id': companyId,
      },
    });
    if (!res.ok) throw new Error('Failed to switch company');
    const data = await res.json();
    setState((s) => ({
      ...s,
      company: data.company || s.company,
      companyId: data.companyId || s.companyId,
      permissions: data.permissions || s.permissions,
      isPlatformOwner: data.isPlatformOwner ?? s.isPlatformOwner,
    }));
  };

  return (
    <AuthContext.Provider value={{
      ...state,
      signIn,
      signOut,
      changePassword,
      switchCompany,
      loadSession,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export type { AuthState, Employee, Company };
