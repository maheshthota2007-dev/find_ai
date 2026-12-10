import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { LandingPage } from './components/LandingPage';

const AuthView = lazy(() =>
  import('./components/AuthView').then((m) => ({ default: m.AuthView })),
);
const WorkspaceLayout = lazy(() =>
  import('./components/WorkspaceLayout').then((m) => ({ default: m.WorkspaceLayout })),
);
const SetupDiagnosticsModal = lazy(() =>
  import('./components/SetupDiagnosticsModal').then((m) => ({
    default: m.SetupDiagnosticsModal,
  })),
);

type AppView = 'landing' | 'auth' | 'callback' | 'workspace';

function resolveViewFromPath(pathname: string): AppView {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/auth/callback') return 'callback';
  if (normalized === '/auth') return 'auth';
  if (normalized === '/dashboard') return 'workspace';
  return 'landing';
}

function getPathForView(view: AppView): string {
  switch (view) {
    case 'auth':
      return '/auth';
    case 'callback':
      return '/auth/callback';
    case 'workspace':
      return '/dashboard';
    default:
      return '/';
  }
}

function RouteLoader({ message }: { message?: string }) {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#070B14] flex flex-col items-center justify-center gap-3 px-6 text-center">
      <div className="h-7 w-7 rounded-full border-2 border-blue-600 border-t-transparent animate-spin" />
      {message && (
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{message}</p>
      )}
    </div>
  );
}

function AppShell() {
  const { user, loading, processingOAuthCallback, authError } = useAuth();
  const [view, setView] = useState<AppView>(() =>
    typeof window !== 'undefined' ? resolveViewFromPath(window.location.pathname) : 'landing',
  );
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [setupModalOpen, setSetupModalOpen] = useState(false);

  const navigateTo = useCallback((nextView: AppView, options?: { replace?: boolean }) => {
    setView(nextView);
    if (typeof window !== 'undefined') {
      const targetPath = getPathForView(nextView);
      const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
      if (currentPath !== targetPath || window.location.search || window.location.hash) {
        if (options?.replace) {
          window.history.replaceState({}, '', targetPath);
        } else {
          window.history.pushState({}, '', targetPath);
        }
      }
    }
  }, []);

  // Support browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      setView(resolveViewFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Handle OAuth callback completion, protected /dashboard guard, and authenticated /auth redirect
  useEffect(() => {
    if (loading || processingOAuthCallback) return;

    if (view === 'callback') {
      if (user) {
        navigateTo('workspace', { replace: true });
      } else {
        navigateTo('auth', { replace: true });
      }
      return;
    }

    if (view === 'workspace' && !user) {
      navigateTo('auth', { replace: true });
      return;
    }

    if (view === 'auth' && user) {
      navigateTo('workspace', { replace: true });
      return;
    }

    if (view === 'landing' && authError && !user) {
      navigateTo('auth', { replace: true });
    }
  }, [view, user, loading, processingOAuthCallback, authError, navigateTo]);

  if (view === 'callback' || (view === 'workspace' && loading)) {
    return (
      <>
        <RouteLoader
          message={
            view === 'callback'
              ? 'Completing Google authentication...'
              : 'Restoring your FindIt AI session...'
          }
        />
        {setupModalOpen && (
          <Suspense fallback={null}>
            <SetupDiagnosticsModal
              open={setupModalOpen}
              onClose={() => setSetupModalOpen(false)}
            />
          </Suspense>
        )}
      </>
    );
  }

  const effectiveView: AppView =
    view === 'workspace' && !loading && !user ? 'auth' : view;

  return (
    <>
      {effectiveView === 'landing' && (
        <LandingPage
          onNavigateAuth={(mode = 'signin') => {
            setAuthMode(mode);
            navigateTo('auth');
          }}
          onNavigateApp={() => navigateTo(user ? 'workspace' : 'auth')}
          onOpenSetupGuide={() => setSetupModalOpen(true)}
        />
      )}

      {effectiveView === 'auth' && (
        <Suspense fallback={<RouteLoader />}>
          <AuthView
            initialMode={authMode}
            onBack={() => navigateTo('landing')}
            onSuccess={() => navigateTo('workspace', { replace: true })}
            onOpenSetupGuide={() => setSetupModalOpen(true)}
          />
        </Suspense>
      )}

      {effectiveView === 'workspace' && user && (
        <Suspense fallback={<RouteLoader />}>
          <WorkspaceLayout
            onBackToLanding={() => navigateTo('landing')}
            onOpenSetupGuide={() => setSetupModalOpen(true)}
          />
        </Suspense>
      )}

      {setupModalOpen && (
        <Suspense fallback={null}>
          <SetupDiagnosticsModal
            open={setupModalOpen}
            onClose={() => setSetupModalOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ThemeProvider>
  );
}
