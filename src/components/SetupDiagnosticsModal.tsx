import React from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  X,
  Database,
  KeyRound,
  HardDrive,
  Cpu,
  ShieldCheck,
  Radio,
  Lock,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { BackendDiagnosticStatus } from '../types/domain';

interface SetupDiagnosticsModalProps {
  open: boolean;
  onClose: () => void;
}

type CheckBadgeState = 'VERIFIED' | 'MISSING' | 'CONNECTION FAILED' | 'CONFIGURATION REQUIRED';

function getStatusColor(status?: BackendDiagnosticStatus) {
  switch (status) {
    case 'CONNECTED':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'API ERROR':
    case 'PERMISSION DENIED':
      return 'text-red-600 dark:text-red-400';
    default:
      return 'text-amber-600 dark:text-amber-400';
  }
}

function StatusPill({ state }: { state: CheckBadgeState }) {
  const styles: Record<CheckBadgeState, string> = {
    VERIFIED:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/70',
    MISSING:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/70',
    'CONFIGURATION REQUIRED':
      'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-cyan-300 dark:border-blue-800/70',
    'CONNECTION FAILED':
      'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800/70',
  };
  return (
    <span
      className={`inline-block font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded border whitespace-nowrap ${styles[state]}`}
    >
      {state}
    </span>
  );
}

export function SetupDiagnosticsModal({ open, onClose }: SetupDiagnosticsModalProps) {
  const { config, health, realtimeStatus, checkingHealth, refreshHealth } = useAuth();
  if (!open) return null;

  const hasSupabaseUrl = Boolean(config?.supabaseUrl || health?.supabaseUrlConfigured);
  const hasPublishableKey = Boolean(config?.supabaseConfigured || health?.supabaseConfigured);
  const hasSecretKey = Boolean(health?.supabaseAdminConfigured);
  const hasGeminiKey = Boolean(health?.aiConfigured);

  const overallStatus: BackendDiagnosticStatus = health?.status || 'MISSING CONFIGURATION';
  const supabaseUrlState: CheckBadgeState = hasSupabaseUrl ? 'VERIFIED' : 'MISSING';
  const publishableKeyState: CheckBadgeState = hasPublishableKey ? 'VERIFIED' : 'MISSING';
  const secretKeyState: CheckBadgeState = hasSecretKey ? 'VERIFIED' : 'MISSING';
  const geminiKeyState: CheckBadgeState = hasGeminiKey ? 'VERIFIED' : 'MISSING';
  const healthEndpointState: CheckBadgeState = health ? 'VERIFIED' : 'CONNECTION FAILED';
  const authState: CheckBadgeState = !hasSupabaseUrl
    ? 'CONFIGURATION REQUIRED'
    : health?.authReachable
      ? 'VERIFIED'
      : 'CONNECTION FAILED';
  const googleOAuthState: CheckBadgeState = !hasPublishableKey
    ? 'CONFIGURATION REQUIRED'
    : health?.googleOAuthEnabled
      ? 'VERIFIED'
      : 'CONFIGURATION REQUIRED';
  const dbConnectionState: CheckBadgeState = !hasSecretKey
    ? 'CONFIGURATION REQUIRED'
    : !health?.databaseReachable
      ? 'CONNECTION FAILED'
      : health?.schemaReady
        ? 'VERIFIED'
        : 'CONFIGURATION REQUIRED';
  const permissionsState: CheckBadgeState =
    !hasSecretKey || !health?.schemaReady
      ? 'CONFIGURATION REQUIRED'
      : health?.tablePermissionsReady
        ? 'VERIFIED'
        : 'CONNECTION FAILED';
  const matchingConfigState: CheckBadgeState =
    !hasSecretKey || !health?.schemaReady
      ? 'CONFIGURATION REQUIRED'
      : health?.matchingConfigAccessible
        ? 'VERIFIED'
        : 'CONNECTION FAILED';
  const rlsState: CheckBadgeState =
    !hasSecretKey || !health?.schemaReady
      ? 'CONFIGURATION REQUIRED'
      : health?.rlsReady
        ? 'VERIFIED'
        : 'CONFIGURATION REQUIRED';
  const storageState: CheckBadgeState = !hasSecretKey
    ? 'CONFIGURATION REQUIRED'
    : health?.storageError
      ? 'CONNECTION FAILED'
      : health?.storageBucketsReady
        ? 'VERIFIED'
        : 'CONFIGURATION REQUIRED';
  const realtimeState: CheckBadgeState =
    !hasPublishableKey || realtimeStatus === 'UNCONFIGURED' || realtimeStatus === 'CHECKING'
      ? 'CONFIGURATION REQUIRED'
      : realtimeStatus === 'CONNECTED'
        ? 'VERIFIED'
        : 'CONNECTION FAILED';
  const geminiConnectionState: CheckBadgeState = !hasGeminiKey
    ? 'CONFIGURATION REQUIRED'
    : health?.aiVerified
      ? 'VERIFIED'
      : 'CONNECTION FAILED';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="max-w-2xl w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 max-h-[90vh] overflow-y-auto space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                Backend &amp; Supabase Diagnostics
              </h2>
              <span className={`font-mono text-xs font-semibold ${getStatusColor(overallStatus)}`}>
                {overallStatus}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Project URL:{' '}
              <code className="font-mono">
                {config?.supabaseUrl || 'https://agcuyzyrwagbxbsgxsqk.supabase.co'}
              </code>
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close diagnostics"
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {/* Supabase URL */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3">
            <Database className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">Supabase URL</p>
                <StatusPill state={supabaseUrlState} />
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1 font-mono truncate">
                {config?.supabaseUrl || 'https://agcuyzyrwagbxbsgxsqk.supabase.co'}
              </p>
            </div>
          </div>

          {/* Backend Health Endpoint */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3">
            <Radio className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">Backend Health Endpoint</p>
                <StatusPill state={healthEndpointState} />
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {health
                  ? 'GET /api/health responded cleanly'
                  : 'Unable to reach /api/health endpoint'}
              </p>
            </div>
          </div>

          {/* Publishable Key */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3">
            <KeyRound className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">Frontend Publishable Key</p>
                <StatusPill state={publishableKeyState} />
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {publishableKeyState === 'VERIFIED'
                  ? 'VITE_SUPABASE_PUBLISHABLE_KEY loaded (value hidden).'
                  : 'Set VITE_SUPABASE_PUBLISHABLE_KEY in .env or frontend build secrets, then rebuild/restart.'}
              </p>
            </div>
          </div>

          {/* Secret Key */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3">
            <KeyRound className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">Backend Secret Key</p>
                <StatusPill state={secretKeyState} />
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {secretKeyState === 'VERIFIED'
                  ? 'SUPABASE_SECRET_KEY loaded server-side only (value hidden).'
                  : 'Set SUPABASE_SECRET_KEY in .env or server secrets (never prefix with VITE_) and restart server.'}
              </p>
            </div>
          </div>

          {/* Gemini API Key */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3">
            <KeyRound className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">Gemini API Key</p>
                <StatusPill state={geminiKeyState} />
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {geminiKeyState === 'VERIFIED'
                  ? 'GEMINI_API_KEY loaded server-side only (value hidden).'
                  : 'Set GEMINI_API_KEY in .env or server secrets (never prefix with VITE_) and restart server.'}
              </p>
            </div>
          </div>

          {/* Gemini API Connection */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3">
            <Cpu className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">Gemini API Connection</p>
                <StatusPill state={geminiConnectionState} />
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {geminiConnectionState === 'VERIFIED'
                  ? `Model ${health?.aiModel || 'gemini-4-hydrogen'} verified & ready.`
                  : geminiConnectionState === 'CONFIGURATION REQUIRED'
                    ? 'Prerequisite: set GEMINI_API_KEY in server secrets before verifying model connectivity.'
                    : `API check failed: ${health?.aiError || 'Verify GEMINI_API_KEY validity, billing, and model access.'}`}
              </p>
            </div>
          </div>

          {/* Auth Availability */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3">
            <Lock className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">Supabase Auth Connection</p>
                <StatusPill state={authState} />
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {authState === 'CONFIGURATION REQUIRED'
                  ? 'Prerequisite: set SUPABASE_URL in environment.'
                  : health?.authReachable
                    ? 'Auth service & JWKS reachable.'
                    : `${health?.authError || 'Auth service unreachable.'} Check SUPABASE_URL and network access.`}
              </p>
            </div>
          </div>

          {/* Google OAuth Provider */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3">
            <Lock className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">Google OAuth Provider</p>
                <StatusPill state={googleOAuthState} />
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {!hasPublishableKey
                  ? 'Prerequisite: set VITE_SUPABASE_PUBLISHABLE_KEY to inspect Auth provider settings.'
                  : health?.googleOAuthEnabled
                    ? 'Google provider enabled in Supabase Auth (complete a real sign-in on /auth to confirm).'
                    : 'Enable Google in Supabase Dashboard → Authentication → Providers with your Google Client ID & Secret.'}
              </p>
            </div>
          </div>

          {/* PostgreSQL Connectivity & Schema Availability */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3">
            <Database className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">Supabase DB &amp; Schema (14 Tables)</p>
                <StatusPill state={dbConnectionState} />
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {!hasSecretKey
                  ? 'Prerequisite: set SUPABASE_SECRET_KEY on the server to verify database tables.'
                  : !health?.databaseReachable
                    ? `${health?.databaseError || 'PostgreSQL unreachable.'} Check SUPABASE_URL and SUPABASE_SECRET_KEY.`
                    : health?.schemaReady
                      ? 'Database reachable & all 14 tables exist.'
                      : `Missing tables: ${health?.missingTables?.join(', ') || 'Schema uninitialized'}. Run 001_initial_schema.sql in Supabase SQL Editor.`}
              </p>
            </div>
          </div>

          {/* Table Permissions (GRANT Check) */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3">
            <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">Table Permissions (GRANT Check)</p>
                <StatusPill state={permissionsState} />
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {!hasSecretKey
                  ? 'Prerequisite: set SUPABASE_SECRET_KEY on the server.'
                  : !health?.schemaReady
                    ? 'Prerequisite: create all 14 tables via 001_initial_schema.sql first.'
                    : health?.tablePermissionsReady
                      ? 'service_role privileges verified on all 14 tables.'
                      : health?.permissionDeniedTables && health.permissionDeniedTables.length > 0
                        ? `PERMISSION DENIED (42501) on ${health.permissionDeniedTables.length} table(s): ${health.permissionDeniedTables.slice(0, 4).join(', ')}${health.permissionDeniedTables.length > 4 ? ` +${health.permissionDeniedTables.length - 4} more` : ''}. Run 005_repair_permissions_and_rls.sql in Supabase SQL Editor.`
                        : health?.databaseError || 'Unable to verify table grants.'}
              </p>
            </div>
          </div>

          {/* matching_config Access */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3">
            <Database className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">
                  <code className="font-mono">matching_config</code> Access
                </p>
                <StatusPill state={matchingConfigState} />
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {!hasSecretKey
                  ? 'Prerequisite: set SUPABASE_SECRET_KEY on the server.'
                  : !health?.schemaReady
                    ? 'Prerequisite: initialize schema via 001_initial_schema.sql first.'
                    : health?.matchingConfigAccessible
                      ? 'Server read/write & admin-only RLS verified.'
                      : `${health?.matchingConfigError || 'Access blocked.'} Run 005_repair_permissions_and_rls.sql in Supabase SQL Editor.`}
              </p>
            </div>
          </div>

          {/* RLS Policies */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3">
            <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">Row Level Security (RLS)</p>
                <StatusPill state={rlsState} />
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {!hasSecretKey
                  ? 'Prerequisite: set SUPABASE_SECRET_KEY on the server.'
                  : !health?.schemaReady
                    ? 'Prerequisite: create all 14 tables before configuring RLS.'
                    : health?.rlsReady
                      ? 'Policies verified across all 14 tables.'
                      : `${health?.rlsError || `Missing policies: ${health?.missingPolicies?.join(', ') || 'uninitialized'}`}. Run 002_rls_policies.sql & 005_repair_permissions_and_rls.sql.`}
              </p>
            </div>
          </div>

          {/* Private Storage Buckets */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3">
            <HardDrive className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">Private Storage Buckets</p>
                <StatusPill state={storageState} />
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {!hasSecretKey
                  ? 'Prerequisite: set SUPABASE_SECRET_KEY on the server to verify buckets.'
                  : health?.storageError
                    ? `${health.storageError} Verify SUPABASE_SECRET_KEY.`
                    : health?.storageBucketsReady
                      ? '3 private buckets active (signed URL access only).'
                      : `Missing or public buckets: ${health?.missingBuckets?.join(', ') || 'uninitialized'}. Run 003_storage_buckets.sql in Supabase SQL Editor.`}
              </p>
            </div>
          </div>

          {/* Realtime WebSocket Connectivity */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start gap-3">
            <Radio className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900 dark:text-white">Supabase Realtime</p>
                <StatusPill state={realtimeState} />
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">
                {!hasPublishableKey || realtimeStatus === 'UNCONFIGURED'
                  ? 'Prerequisite: set VITE_SUPABASE_PUBLISHABLE_KEY to test Realtime WebSocket subscriptions.'
                  : realtimeStatus === 'CONNECTED'
                    ? 'Live WebSocket channel subscribed cleanly.'
                    : realtimeStatus === 'CHECKING'
                      ? 'Testing live WebSocket subscription...'
                      : 'Realtime WebSocket handshake failed. Verify project URL, publishable key, and 001/005 publications.'}
              </p>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-2">
          <p className="font-semibold text-slate-900 dark:text-white">Required Setup Steps</p>
          <ol className="list-decimal list-inside space-y-1.5 text-slate-600 dark:text-slate-300">
            <li>
              Configure <code className="font-mono">VITE_SUPABASE_PUBLISHABLE_KEY</code>,{' '}
              <code className="font-mono">SUPABASE_PUBLISHABLE_KEY</code>,{' '}
              <code className="font-mono">SUPABASE_SECRET_KEY</code>, and{' '}
              <code className="font-mono">GEMINI_API_KEY</code> in AI Studio <strong>Settings &gt; Secrets</strong>.
            </li>
            <li>
              In Supabase SQL Editor, run <code className="font-mono">supabase/migrations/001_initial_schema.sql</code>,{' '}
              <code className="font-mono">002_rls_policies.sql</code>,{' '}
              <code className="font-mono">003_storage_buckets.sql</code>,{' '}
              <code className="font-mono">004_future_ecosystem.sql</code>, and{' '}
              <code className="font-mono">005_repair_permissions_and_rls.sql</code> in order (all five are safely rerunnable).
            </li>
            <li>
              <strong>Google Cloud Console &amp; Supabase OAuth Setup Guide:</strong>
              <ul className="list-disc list-inside ml-3 mt-1 space-y-1 text-slate-600 dark:text-slate-400">
                <li>
                  In <strong>Google Cloud Console &rarr; APIs &amp; Services &rarr; Credentials</strong>, create an OAuth 2.0 Client ID (<strong>Web application</strong>) with Authorized redirect URI:{' '}
                  <code className="font-mono break-all text-slate-800 dark:text-slate-200">
                    {health?.oauthCallbackUrl || 'https://agcuyzyrwagbxbsgxsqk.supabase.co/auth/v1/callback'}
                  </code>
                </li>
                <li>
                  In <strong>Supabase Dashboard &rarr; Authentication &rarr; Sign In / Providers &rarr; Google</strong>, toggle <strong>Enable Sign in with Google</strong> ON, paste your Google Client ID &amp; Client Secret, and click <strong>Save</strong>.
                </li>
                <li>
                  In <strong>Supabase Dashboard &rarr; Authentication &rarr; URL Configuration</strong>, set Site URL and add{' '}
                  <code className="font-mono break-all text-slate-800 dark:text-slate-200">
                    {typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : 'http://localhost:3000/auth/callback'}
                  </code>{' '}
                  (plus your production <code className="font-mono">https://&lt;your-domain&gt;/auth/callback</code>) under <strong>Redirect URLs</strong>.
                </li>
              </ul>
            </li>
            <li>
              To promote an administrator account, execute:{' '}
              <code className="font-mono">UPDATE public.profiles SET role = &apos;admin&apos; WHERE email = &apos;your-email&apos;;</code>
            </li>
          </ol>
        </div>

        <div className="flex items-center justify-between pt-2">
          <div className="flex items-center gap-2 text-xs">
            {health?.ok ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                <CheckCircle2 className="w-4 h-4" /> CONNECTED
                {health.checkedAt && (
                  <span className="text-slate-400 font-mono">
                    · {new Date(health.checkedAt).toLocaleTimeString()}
                  </span>
                )}
              </span>
            ) : (
              <span className={`inline-flex items-center gap-1.5 font-medium ${getStatusColor(overallStatus)}`}>
                <AlertTriangle className="w-4 h-4" /> {overallStatus}
              </span>
            )}
          </div>
          <button
            onClick={() => refreshHealth()}
            disabled={checkingHealth}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium"
          >
            {checkingHealth && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {checkingHealth ? 'Checking...' : 'Re-check Connection'}
          </button>
        </div>
      </div>
    </div>
  );
}
