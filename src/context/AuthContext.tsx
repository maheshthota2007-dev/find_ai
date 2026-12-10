import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getSupabaseClient, loadRuntimeConfig } from '../lib/supabaseClient';
import { apiRequest } from '../lib/api';
import { pingRealtimeHealth, type RealtimeHealthState } from '../lib/realtime';
import type { HealthDiagnostics, Profile, RuntimeConfig } from '../types/domain';

export type RealtimeConnectionState = RealtimeHealthState;

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  config: RuntimeConfig | null;
  health: HealthDiagnostics | null;
  realtimeStatus: RealtimeConnectionState;
  checkingHealth: boolean;
  loading: boolean;
  processingOAuthCallback: boolean;
  isPasswordRecovery: boolean;
  authError: string | null;
  clearAuthError: () => void;
  clearPasswordRecovery: () => void;
  setAuthError: (message: string | null) => void;
  refreshProfile: () => Promise<void>;
  refreshHealth: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  session: null,
  profile: null,
  config: null,
  health: null,
  realtimeStatus: 'UNCONFIGURED',
  checkingHealth: false,
  loading: true,
  processingOAuthCallback: false,
  isPasswordRecovery: false,
  authError: null,
  clearAuthError: () => {},
  clearPasswordRecovery: () => {},
  setAuthError: () => {},
  refreshProfile: async () => {},
  refreshHealth: async () => {},
  signOut: async () => {},
});

export function formatOAuthErrorMessage(
  errorCode?: string | null,
  errorDescription?: string | null,
): string {
  const combined = `${errorCode || ''} ${errorDescription || ''}`.toLowerCase();
  if (combined.includes('provider is not enabled') || combined.includes('unsupported provider')) {
    return 'Google login is disabled in Supabase Auth (Unsupported provider: provider is not enabled). Enable the Google provider in Supabase Dashboard → Authentication → Sign In / Providers and add your Google OAuth Client ID and Secret.';
  }
  if (combined.includes('access_denied') || combined.includes('cancelled') || combined.includes('canceled')) {
    return 'Google sign-in was cancelled before completion. You can try again or sign in with email and password.';
  }
  if (combined.includes('redirect_uri_mismatch') || combined.includes('redirect')) {
    return `OAuth redirect mismatch: ${errorDescription || errorCode}. Verify that Supabase callback and ${window.location.origin}/auth/callback are allowed in Google Cloud Console and Supabase URL Configuration.`;
  }
  if (errorDescription) {
    return errorDescription;
  }
  if (errorCode) {
    return `Google authentication failed (${errorCode}).`;
  }
  return 'Google authentication could not be completed. Please try again.';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [config, setConfig] = useState<RuntimeConfig | null>(null);
  const [health, setHealth] = useState<HealthDiagnostics | null>(null);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeConnectionState>('UNCONFIGURED');
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [loading, setLoading] = useState(true);
  const [processingOAuthCallback, setProcessingOAuthCallback] = useState(
    () =>
      typeof window !== 'undefined' &&
      window.location.pathname.replace(/\/+$/, '') === '/auth/callback',
  );
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(
    () =>
      typeof window !== 'undefined' &&
      (window.location.search.includes('type=recovery') ||
        window.location.hash.includes('type=recovery')),
  );
  const [authError, setAuthError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const healthInFlightRef = useRef<Promise<void> | null>(null);
  const lastTokenRef = useRef<string | null>(null);
  const lastUserIdRef = useRef<string | null>(null);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const clearPasswordRecovery = useCallback(() => {
    setIsPasswordRecovery(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshHealth = useCallback(async () => {
    if (healthInFlightRef.current) {
      return healthInFlightRef.current;
    }

    const run = (async () => {
      if (mountedRef.current) setCheckingHealth(true);
      try {
        const cfg = await loadRuntimeConfig(true);
        if (!mountedRef.current) return;
        setConfig(cfg);

        const [healthRes, rtState] = await Promise.all([
          fetch('/api/health', { cache: 'no-store' })
            .then((r) => (r.ok ? (r.json() as Promise<HealthDiagnostics>) : null))
            .catch(() => null),
          (async () => {
            if (mountedRef.current) setRealtimeStatus('CHECKING');
            return pingRealtimeHealth(3500);
          })(),
        ]);

        if (!mountedRef.current) return;
        if (healthRes) setHealth(healthRes);
        setRealtimeStatus(rtState);
      } catch {
        // Ignore transient network failures
      } finally {
        if (mountedRef.current) setCheckingHealth(false);
        healthInFlightRef.current = null;
      }
    })();

    healthInFlightRef.current = run;
    return run;
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const res = await apiRequest<{ profile: Profile }>('/me');
      if (mountedRef.current) {
        setProfile(res.profile);
      }
    } catch {
      if (mountedRef.current) {
        setProfile(null);
      }
    }
  }, []);

  // Load user profile outside the synchronous Supabase auth state lock whenever user.id changes
  useEffect(() => {
    if (!user?.id) {
      setProfile(null);
      return;
    }
    let cancelled = false;
    apiRequest<{ profile: Profile }>('/me')
      .then((res) => {
        if (!cancelled && mountedRef.current) {
          setProfile(res.profile);
        }
      })
      .catch(() => {
        if (!cancelled && mountedRef.current) {
          setProfile(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Single Auth lifecycle per Provider mount (StrictMode-safe, zero async work in auth callback)
  useEffect(() => {
    let active = true;
    let subscription: { unsubscribe: () => void } | null = null;

    const applySession = (nextSession: Session | null) => {
      if (!active || !mountedRef.current) return;
      const nextToken = nextSession?.access_token ?? null;
      const nextUserId = nextSession?.user?.id ?? null;

      if (nextToken === lastTokenRef.current && nextUserId === lastUserIdRef.current) {
        return;
      }
      lastTokenRef.current = nextToken;
      lastUserIdRef.current = nextUserId;

      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        setAuthError(null);
      } else {
        setProfile(null);
      }
    };

    async function init() {
      const normalizedPath =
        typeof window !== 'undefined' ? window.location.pathname.replace(/\/+$/, '') || '/' : '/';
      const isCallbackRoute = normalizedPath === '/auth/callback';

      // Inspect URL query & hash before Supabase consumes/mutates them
      const searchParams =
        typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const hashParams =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.hash.replace(/^#/, ''))
          : null;

      const urlError =
        searchParams?.get('error') ||
        hashParams?.get('error') ||
        searchParams?.get('error_code') ||
        hashParams?.get('error_code');
      const urlErrorDesc =
        searchParams?.get('error_description') || hashParams?.get('error_description');
      const authCode = searchParams?.get('code') || null;
      const hasOAuthCode = Boolean(authCode || hashParams?.get('access_token'));

      if (urlError || urlErrorDesc) {
        if (active && mountedRef.current) {
          setAuthError(formatOAuthErrorMessage(urlError, urlErrorDesc));
        }
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', '/auth');
        }
      }

      try {
        const cfg = await loadRuntimeConfig();
        if (!active || !mountedRef.current) return;
        setConfig(cfg);

        // Run backend + realtime diagnostics non-blocking so session restore is immediate
        void refreshHealth();

        const supabase = await getSupabaseClient();
        if (!supabase || !active) {
          if (active && mountedRef.current) {
            if (isCallbackRoute && !urlError && !urlErrorDesc) {
              setAuthError('Supabase client is not configured to complete OAuth callback.');
            }
            setLoading(false);
            setProcessingOAuthCallback(false);
          }
          return;
        }

        // Register listener synchronously before or immediately with getSession;
        // callback remains strictly synchronous (never awaits Supabase/fetch inside auth lock)
        const authListener = supabase.auth.onAuthStateChange((event, nextSession) => {
          if (!active) return;
          if (event === 'PASSWORD_RECOVERY' && mountedRef.current) {
            setIsPasswordRecovery(true);
          }
          applySession(nextSession);
        });

        if (!active) {
          authListener.data.subscription.unsubscribe();
          return;
        }
        subscription = authListener.data.subscription;

        let { data, error: sessionErr } = await supabase.auth.getSession();
        if (!active || !mountedRef.current) return;

        // Defensive PKCE exchange fallback if URL code was not yet consumed
        if (isCallbackRoute && authCode && !data.session && !sessionErr && !urlError && !urlErrorDesc) {
          const exchanged = await supabase.auth.exchangeCodeForSession(authCode);
          if (!active || !mountedRef.current) return;
          if (exchanged.error) {
            sessionErr = exchanged.error;
          } else if (exchanged.data.session) {
            data = { session: exchanged.data.session };
          }
        }

        if (sessionErr) {
          setAuthError(formatOAuthErrorMessage(sessionErr.message, null));
        } else if (isCallbackRoute && hasOAuthCode && !data.session && !urlError && !urlErrorDesc) {
          setAuthError(
            'Unable to exchange Google authorization code for a session. Please try signing in again.',
          );
        }

        applySession(data.session);

        // Scrub transient OAuth query/hash tokens from address bar once exchanged
        if (
          typeof window !== 'undefined' &&
          (window.location.search.includes('code=') ||
            window.location.search.includes('error') ||
            window.location.hash.includes('access_token=') ||
            window.location.hash.includes('error'))
        ) {
          window.history.replaceState({}, '', window.location.pathname);
        }
      } finally {
        if (active && mountedRef.current) {
          setProcessingOAuthCallback(false);
          setLoading(false);
        }
      }
    }

    void init();

    return () => {
      active = false;
      subscription?.unsubscribe();
      subscription = null;
    };
  }, [refreshHealth]);

  const signOut = useCallback(async () => {
    const supabase = await getSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    lastTokenRef.current = null;
    lastUserIdRef.current = null;
    if (mountedRef.current) {
      setUser(null);
      setSession(null);
      setProfile(null);
      setIsPasswordRecovery(false);
      setAuthError(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        config,
        health,
        realtimeStatus,
        checkingHealth,
        loading,
        processingOAuthCallback,
        isPasswordRecovery,
        authError,
        clearAuthError,
        clearPasswordRecovery,
        setAuthError,
        refreshProfile,
        refreshHealth,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
