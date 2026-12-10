import React, { useState } from 'react';
import { ArrowLeft, AlertTriangle, CheckCircle2, Loader2, Mail, Lock, User } from 'lucide-react';
import { getSupabaseClient, loadRuntimeConfig } from '../lib/supabaseClient';
import { formatOAuthErrorMessage, useAuth } from '../context/AuthContext';

interface AuthViewProps {
  initialMode?: 'signin' | 'signup' | 'forgot';
  onBack: () => void;
  onSuccess: () => void;
  onOpenSetupGuide: () => void;
}

function GoogleLogoIcon() {
  return (
    <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function AuthView({
  initialMode = 'signin',
  onBack,
  onSuccess,
  onOpenSetupGuide,
}: AuthViewProps) {
  const { config, health, authError, clearAuthError } = useAuth();
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [department, setDepartment] = useState('Computer Science');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const supabaseReady = Boolean(config?.supabaseConfigured);
  const isBusy = loading || googleLoading;
  const activeError = error || authError;
  const isProviderDisabledError = Boolean(
    activeError &&
      (activeError.toLowerCase().includes('provider is not enabled') ||
        activeError.toLowerCase().includes('unsupported provider')),
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isBusy) return;
    setError(null);
    setNotice(null);
    clearAuthError();

    const supabase = await getSupabaseClient();
    if (!supabase) {
      setError('Supabase publishable key is not configured. Open Setup Diagnostics to configure environment secrets.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'signin') {
        const { error: err } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (err) throw err;
        onSuccess();
      } else if (mode === 'signup') {
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim() || email.split('@')[0],
              department,
            },
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
        if (err) throw err;
        if (data.session) {
          onSuccess();
        } else {
          setNotice(
            'Registration submitted. Please check your inbox and verify your email address before signing in.',
          );
        }
      } else {
        const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/auth/callback`,
        });
        if (err) throw err;
        setNotice('Password reset instructions have been sent to your email address.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleAuth() {
    if (isBusy) return;
    setError(null);
    setNotice(null);
    clearAuthError();

    const supabase = await getSupabaseClient();
    if (!supabase) {
      setError('Supabase publishable key is not configured.');
      return;
    }

    setGoogleLoading(true);
    try {
      // Check live Supabase Auth provider settings first so disabled Google OAuth
      // surfaces an actionable in-app error instead of navigating to raw 400 JSON.
      const runtimeCfg = await loadRuntimeConfig();
      if (runtimeCfg.supabaseUrl && runtimeCfg.supabasePublishableKey) {
        try {
          const settingsRes = await fetch(
            `${runtimeCfg.supabaseUrl.replace(/\/$/, '')}/auth/v1/settings`,
            {
              headers: { apikey: runtimeCfg.supabasePublishableKey },
              cache: 'no-store',
            },
          );
          if (settingsRes.ok) {
            const settings = (await settingsRes.json()) as {
              external?: Record<string, boolean>;
            };
            if (settings?.external && settings.external.google === false) {
              throw new Error('Unsupported provider: provider is not enabled');
            }
          }
        } catch (preflightErr) {
          if (
            preflightErr instanceof Error &&
            preflightErr.message.includes('Unsupported provider')
          ) {
            throw preflightErr;
          }
        }
      }

      const { data, error: err } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          queryParams: {
            prompt: 'select_account',
          },
        },
      });
      if (err) throw err;
      if (!data?.url) {
        setGoogleLoading(false);
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Google authentication failed.';
      setError(formatOAuthErrorMessage(rawMsg, null));
      setGoogleLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#070B14] flex flex-col justify-center px-6 py-12">
      <div className="max-w-md w-full mx-auto">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white mb-8 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Landing
        </button>

        <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90">
          <div className="mb-6">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white mb-1">
              {mode === 'signin'
                ? 'Sign in to FindIt AI'
                : mode === 'signup'
                  ? 'Create your campus account'
                  : 'Reset your password'}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {mode === 'signin'
                ? 'Access lost & found reports, AI matches, and verified recoveries.'
                : mode === 'signup'
                  ? 'Register with your institutional or personal email.'
                  : 'Enter your email to receive a password recovery link.'}
            </p>
          </div>

          {!supabaseReady && (
            <div className="mb-6 p-4 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 space-y-2">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Supabase environment keys required
              </div>
              <p>
                Configure <code className="font-mono">VITE_SUPABASE_PUBLISHABLE_KEY</code> and{' '}
                <code className="font-mono">SUPABASE_SECRET_KEY</code> in Settings &gt; Secrets to enable live authentication.
              </p>
              <button
                type="button"
                onClick={onOpenSetupGuide}
                className="font-semibold underline underline-offset-4"
              >
                Open Setup &amp; Migration Guide
              </button>
            </div>
          )}

          {health && supabaseReady && !health.schemaReady && (
            <div className="mb-6 p-4 rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/30 text-xs text-blue-900 dark:text-blue-200 space-y-1.5">
              <p className="font-semibold">Database SQL migrations pending</p>
              <p>
                Run the SQL migration scripts in Supabase SQL Editor before reporting items.{' '}
                <button type="button" onClick={onOpenSetupGuide} className="underline font-semibold">
                  View SQL Scripts
                </button>
              </p>
            </div>
          )}

          {activeError && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                <p className="leading-relaxed">{activeError}</p>
              </div>
              {isProviderDisabledError && (
                <button
                  type="button"
                  onClick={onOpenSetupGuide}
                  className="inline-flex items-center gap-1.5 font-semibold underline underline-offset-4 text-red-800 dark:text-red-200 hover:text-red-950 dark:hover:text-white transition-colors"
                >
                  Open Supabase &amp; Google OAuth Setup Guide
                </button>
              )}
            </div>
          )}

          {notice && (
            <div className="mb-5 p-3.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Full Name
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Alex Rivera"
                      className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Department / Campus Unit
                  </label>
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="Engineering / Student Life"
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="student@university.edu"
                  className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Password
                  </label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setError(null);
                        setNotice(null);
                        clearAuthError();
                      }}
                      className="text-xs text-blue-600 dark:text-cyan-400 hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isBusy || !supabaseReady}
              className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-medium text-sm transition-colors flex items-center justify-center gap-2"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {mode === 'signin'
                ? 'Sign In'
                : mode === 'signup'
                  ? 'Create Account'
                  : 'Send Reset Link'}
            </button>
          </form>

          {mode !== 'forgot' && (
            <>
              <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
                <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
                <span>or</span>
                <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
              </div>

              <button
                type="button"
                onClick={handleGoogleAuth}
                disabled={isBusy || !supabaseReady}
                aria-busy={googleLoading}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800/80 hover:border-slate-400 dark:hover:border-slate-600 shadow-xs hover:shadow-sm active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/70 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 text-sm font-semibold text-slate-800 dark:text-slate-100 transition-all duration-150 flex items-center justify-center gap-3"
              >
                {googleLoading ? (
                  <Loader2 className="w-[18px] h-[18px] animate-spin shrink-0 text-blue-600 dark:text-cyan-400" />
                ) : (
                  <GoogleLogoIcon />
                )}
                <span>{googleLoading ? 'Connecting to Google...' : 'Continue with Google'}</span>
              </button>
            </>
          )}

          <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
            {mode === 'signin' ? (
              <>
                New to FindIt AI?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setError(null);
                    setNotice(null);
                    clearAuthError();
                  }}
                  className="font-semibold text-blue-600 dark:text-cyan-400 hover:underline"
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError(null);
                    setNotice(null);
                    clearAuthError();
                  }}
                  className="font-semibold text-blue-600 dark:text-cyan-400 hover:underline"
                >
                  Sign in
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
