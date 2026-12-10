import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  CheckCircle2,
  Compass,
  Cpu,
  ImagePlus,
  LayoutDashboard,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  Moon,
  PackagePlus,
  PackageSearch,
  ScanEye,
  Search,
  Settings,
  Shield,
  Sun,
  TrendingUp,
  User as UserIcon,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { apiRequest } from '../lib/api';
import { subscribeToPostgresChanges } from '../lib/realtime';
import { FindItLogo, type LandingTargetTab } from './LandingPage';
import {
  CAMPUS_ZONES,
  type AIMatch,
  type AppNotification,
  type FoundItem,
  type LostItem,
  type Organization,
  type RecoveryRequest,
} from '../types/domain';

const ReportFormView = lazy(() =>
  import('./ReportFormView').then((m) => ({ default: m.ReportFormView })),
);
const SmartMatchingView = lazy(() =>
  import('./SmartMatchingView').then((m) => ({ default: m.SmartMatchingView })),
);
const ItemTrackingView = lazy(() =>
  import('./ItemTrackingView').then((m) => ({ default: m.ItemTrackingView })),
);
const AgentMonitorView = lazy(() =>
  import('./AgentMonitorView').then((m) => ({ default: m.AgentMonitorView })),
);
const AdminDashboardView = lazy(() =>
  import('./AdminDashboardView').then((m) => ({ default: m.AdminDashboardView })),
);
const CampusIntelligenceView = lazy(() =>
  import('./CampusIntelligenceView').then((m) => ({ default: m.CampusIntelligenceView })),
);
const VisualSearchView = lazy(() =>
  import('./VisualSearchView').then((m) => ({ default: m.VisualSearchView })),
);
const FoundDiscoveryView = lazy(() =>
  import('./FoundDiscoveryView').then((m) => ({ default: m.FoundDiscoveryView })),
);

function WorkspaceTabFallback() {
  return (
    <div className="space-y-4 py-4">
      <div className="h-8 w-56 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
      <div className="h-64 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
    </div>
  );
}

type WorkspaceTab =
  | 'dashboard'
  | 'visual-search'
  | 'discover'
  | 'report-lost'
  | 'report-found'
  | 'matching'
  | 'tracking'
  | 'notifications'
  | 'agents'
  | 'campus'
  | 'profile'
  | 'admin';

interface DashboardData {
  stats: {
    totalLost: number;
    totalFound: number;
    potentialMatches: number;
    recoveredItems: number;
    pendingVerification: number;
    recoverySuccessRatePct: number;
  };
  charts?: {
    weeklyTrends: Array<{ date: string; label: string; lost: number; found: number }>;
    monthlyTrends: Array<{ month: string; label: string; reported: number; recovered: number }>;
    categoryDistribution: Array<{ category: string; lost: number; found: number }>;
    locationHotspots: Array<{ zone: string; total: number }>;
  };
  lostItems: LostItem[];
  foundItems: FoundItem[];
  matches: AIMatch[];
  notifications: AppNotification[];
  activities: Array<{
    id: string;
    action: string;
    entity_type: string;
    created_at: string;
    details?: Record<string, unknown>;
  }>;
  recoveryRequests: RecoveryRequest[];
}

function AnimatedNumber({ value, suffix = '' }: { value: number; suffix?: string }) {
  const [display, setDisplay] = useState(0);
  const prevRef = useRef(0);

  useEffect(() => {
    const start = prevRef.current;
    const end = value;
    if (start === end) {
      setDisplay(end);
      return;
    }
    const duration = 550;
    const startTime = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(start + (end - start) * eased);
      setDisplay(current);
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        prevRef.current = end;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return (
    <span className="tabular-nums">
      {display}
      {suffix}
    </span>
  );
}

interface WorkspaceLayoutProps {
  initialTab?: LandingTargetTab;
  onBackToLanding: () => void;
  onOpenSetupGuide: () => void;
}

export function WorkspaceLayout({
  initialTab = 'dashboard',
  onBackToLanding,
  onOpenSetupGuide,
}: WorkspaceLayoutProps) {
  const { user, profile, refreshProfile, signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [tab, setTab] = useState<WorkspaceTab>(initialTab);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Profile Settings form state
  const [profName, setProfName] = useState(profile?.full_name || '');
  const [profDept, setProfDept] = useState(profile?.department || '');
  const [profZone, setProfZone] = useState(profile?.campus_zone || CAMPUS_ZONES[0].name);
  const [profPhone, setProfPhone] = useState(profile?.phone || '');
  const [profPref, setProfPref] = useState<'in_app' | 'email' | 'phone'>(
    profile?.contact_preference || 'in_app',
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (profile) {
      setProfName(profile.full_name || '');
      setProfDept(profile.department || '');
      setProfZone(profile.campus_zone || CAMPUS_ZONES[0].name);
      setProfPhone(profile.phone || '');
      setProfPref(profile.contact_preference || 'in_app');
    }
  }, [profile]);
  const [data, setData] = useState<DashboardData | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>('main-campus');
  const [headerSearch, setHeaderSearch] = useState('');
  const [visualSearchSeed, setVisualSearchSeed] = useState('');
  const [notifPopoverOpen, setNotifPopoverOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setError(null);
    try {
      const [dashRes, orgRes] = await Promise.all([
        apiRequest<DashboardData>('/dashboard'),
        apiRequest<{ organizations: Organization[] }>('/organizations').catch(() => ({
          organizations: [],
        })),
      ]);
      setData(dashRes);
      if (orgRes.organizations.length > 0) {
        setOrganizations(orgRes.organizations);
        if (profile?.institution_id) {
          setSelectedOrgId(profile.institution_id);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [profile?.institution_id]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Supabase Realtime subscriptions for live notifications & matches with safe teardown and bounded retry
  useEffect(() => {
    if (!user?.id) return;

    const unsubNotifs = subscribeToPostgresChanges({
      channelName: `user-notifications-${user.id}`,
      event: 'INSERT',
      table: 'notifications',
      filter: `user_id=eq.${user.id}`,
      onChange: (payload) => {
        const newNotif = payload.new as unknown as AppNotification;
        if (newNotif?.title) {
          setToast(newNotif.title);
        }
        void loadDashboard();
      },
    });

    const unsubMatches = subscribeToPostgresChanges({
      channelName: `user-matches-${user.id}`,
      event: '*',
      table: 'ai_matches',
      onChange: () => {
        void loadDashboard();
      },
    });

    const unsubLost = subscribeToPostgresChanges({
      channelName: `user-lost-items-${user.id}`,
      event: '*',
      table: 'lost_items',
      filter: `user_id=eq.${user.id}`,
      onChange: () => {
        void loadDashboard();
      },
    });

    const unsubFound = subscribeToPostgresChanges({
      channelName: `user-found-items-${user.id}`,
      event: '*',
      table: 'found_items',
      filter: `user_id=eq.${user.id}`,
      onChange: () => {
        void loadDashboard();
      },
    });

    return () => {
      unsubNotifs();
      unsubMatches();
      unsubLost();
      unsubFound();
    };
  }, [user?.id, loadDashboard]);

  async function markNotificationRead(id: string) {
    try {
      await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' });
      setData((prev) =>
        prev
          ? {
              ...prev,
              notifications: prev.notifications.map((n) =>
                n.id === id ? { ...n, is_read: true } : n,
              ),
            }
          : prev,
      );
    } catch {
      // Ignore transient errors
    }
  }

  function handleHeaderSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!headerSearch.trim()) return;
    setVisualSearchSeed(headerSearch.trim());
    setTab('visual-search');
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileError(null);
    setProfileNotice(null);
    if (profName.trim().length < 2) {
      setProfileError('Full name must be at least 2 characters.');
      return;
    }
    setSavingProfile(true);
    try {
      await apiRequest('/me', {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: profName.trim(),
          department: profDept.trim(),
          campus_zone: profZone,
          phone: profPhone.trim(),
          contact_preference: profPref,
        }),
      });
      await refreshProfile();
      setProfileNotice('Profile settings saved to PostgreSQL.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  }

  const unreadCount = (data?.notifications || []).filter((n) => !n.is_read).length;
  const activeOrg = organizations.find((o) => o.id === selectedOrgId);

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    adminOnly?: boolean;
  }> = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { id: 'visual-search', label: 'Scan & Find', icon: ImagePlus },
    { id: 'discover', label: 'Explore Found', icon: Search },
    { id: 'report-lost', label: 'Report Lost', icon: PackageSearch },
    { id: 'report-found', label: 'Report Found', icon: PackagePlus },
    { id: 'matching', label: 'Smart Matching', icon: ScanEye, badge: data?.stats.potentialMatches || undefined },
    { id: 'tracking', label: 'Item Tracking', icon: Compass },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadCount || undefined },
    { id: 'agents', label: 'Agent Command Center', icon: Cpu },
    { id: 'campus', label: 'Campus Map & Intel', icon: MapPin },
    { id: 'profile', label: 'Profile Settings', icon: Settings },
    { id: 'admin', label: 'Admin Console', icon: Shield, adminOnly: true },
  ];

  const visibleNav = navItems.filter((item) => !item.adminOnly || profile?.role === 'admin');

  const tabTitles: Record<WorkspaceTab, string> = {
    dashboard: 'Workspace / Overview',
    'visual-search': 'Workspace / AI Scan & Find',
    discover: 'Workspace / Found Item Discovery',
    'report-lost': 'Workspace / Report Lost Item',
    'report-found': 'Workspace / Report Found Item',
    matching: 'Workspace / AI Smart Matching',
    tracking: 'Workspace / Item Tracking & QR',
    notifications: 'Workspace / Notifications',
    agents: 'Workspace / 10-Agent Command Center',
    campus: 'Workspace / Smart Campus & Predictive Intel',
    profile: 'Workspace / Profile Settings',
    admin: 'Workspace / Admin Console',
  };

  // Compute SVG chart bars from real dashboard stats
  const chartBars = [
    { label: 'Lost', value: data?.stats.totalLost ?? 0, color: '#2563EB' },
    { label: 'Found', value: data?.stats.totalFound ?? 0, color: '#0891B2' },
    { label: 'Matched', value: data?.stats.potentialMatches ?? 0, color: '#D97706' },
    { label: 'Verified', value: data?.stats.pendingVerification ?? 0, color: '#7C3AED' },
    { label: 'Recovered', value: data?.stats.recoveredItems ?? 0, color: '#16A34A' },
  ];
  const maxBar = Math.max(1, ...chartBars.map((b) => b.value));

  const weeklyTrends = data?.charts?.weeklyTrends || [];
  const maxWeekly = Math.max(1, ...weeklyTrends.map((d) => Math.max(d.lost, d.found)));

  const monthlyTrends = data?.charts?.monthlyTrends || [];
  const maxMonthly = Math.max(1, ...monthlyTrends.map((m) => Math.max(m.reported, m.recovered)));

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#050814] text-slate-900 dark:text-slate-100 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800/90 glass-panel">
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <button
            onClick={onBackToLanding}
            className="whitespace-nowrap"
          >
            <FindItLogo size="sm" />
          </button>
          <span className="font-mono text-[11px] px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-cyan-300 uppercase">
            {profile?.role || 'student'}
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      active ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="px-3 py-2">
            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
              {profile?.full_name || user?.email}
            </p>
            <p className="text-xs text-slate-500 truncate">{user?.email}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
            <button
              onClick={signOut}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-slate-950/70 flex">
          <div className="w-72 bg-white dark:bg-slate-900 h-full p-4 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-200 dark:border-slate-800">
                <span className="font-display font-bold text-lg">FindIt AI</span>
                <button onClick={() => setMobileMenuOpen(false)} aria-label="Close navigation">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="space-y-1">
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium ${
                        tab === item.id
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="w-4 h-4" />
                        {item.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            <button
              onClick={signOut}
              className="w-full py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs text-red-600 font-medium"
            >
              Sign Out
            </button>
          </div>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/50 backdrop-blur flex items-center justify-between gap-3 relative z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800"
            >
              <Menu className="w-4 h-4" />
            </button>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300 truncate hidden xl:block">
              {tabTitles[tab]}
            </p>

            {/* Quick Visual Search 2.0 Bar */}
            <form onSubmit={handleHeaderSearchSubmit} className="hidden sm:flex items-center relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
              <input
                type="text"
                value={headerSearch}
                onChange={(e) => setHeaderSearch(e.target.value)}
                placeholder="Search items via Visual Search 2.0..."
                className="w-56 md:w-64 pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </form>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Multi-Organization Selector */}
            {organizations.length > 0 && (
              <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs">
                <Building2 className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400 shrink-0" />
                <select
                  aria-label="Select organization venue"
                  value={selectedOrgId}
                  onChange={(e) => setSelectedOrgId(e.target.value)}
                  className="bg-transparent text-slate-700 dark:text-slate-200 font-medium focus:outline-none max-w-[170px] truncate"
                >
                  {organizations.map((org) => (
                    <option key={org.id} value={org.id} className="bg-white dark:bg-slate-900">
                      {org.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Notifications Popover */}
            <div className="relative">
              <button
                onClick={() => setNotifPopoverOpen((o) => !o)}
                aria-label="Open notifications"
                className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-blue-600 text-white font-mono text-[10px] flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifPopoverOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl p-4 space-y-3 z-50">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      Notifications ({unreadCount} unread)
                    </span>
                    <button
                      onClick={() => {
                        setNotifPopoverOpen(false);
                        setTab('notifications');
                      }}
                      className="text-blue-600 dark:text-cyan-400 hover:underline"
                    >
                      View all
                    </button>
                  </div>
                  {(data?.notifications || []).length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">No alerts yet.</p>
                  ) : (
                    <div className="space-y-2 max-h-60 overflow-y-auto">
                      {(data?.notifications || []).slice(0, 4).map((n) => (
                        <button
                          key={n.id}
                          onClick={() => markNotificationRead(n.id)}
                          className={`w-full text-left p-2.5 rounded-lg border text-xs ${
                            n.is_read
                              ? 'border-slate-200 dark:border-slate-800 text-slate-500'
                              : 'border-blue-300 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/30 text-slate-900 dark:text-white'
                          }`}
                        >
                          <p className="font-semibold truncate">{n.title}</p>
                          <p className="line-clamp-2 opacity-80 mt-0.5">{n.message}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              onClick={onOpenSetupGuide}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Wrench className="w-3.5 h-3.5" />
              Diagnostics
            </button>

            <button
              onClick={() => setTab('report-lost')}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap"
            >
              Report Lost
            </button>
          </div>
        </header>

        {toast && (
          <div className="mx-6 mt-4 p-3.5 rounded-xl border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 flex items-center justify-between text-xs text-blue-900 dark:text-blue-200">
            <span>Real-time update: {toast}</span>
            <button onClick={() => setToast(null)} className="underline">
              Dismiss
            </button>
          </div>
        )}

        <main className="flex-1 p-6 sm:p-8 max-w-7xl w-full mx-auto">
          {tab === 'dashboard' && (
            <div className="space-y-8">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-blue-600 dark:text-cyan-400 mb-1">
                    {activeOrg ? `${activeOrg.name} · ${activeOrg.sector_type}` : 'FindIt AI 2030 Ecosystem'}
                  </p>
                  <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                    Welcome back, {profile?.full_name || 'Campus Member'}
                  </h1>
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Real-time overview of lost reports, found submissions, AI matches, and verified recoveries.
                  </p>
                </div>
              <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    onClick={() => setTab('visual-search')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white text-xs font-semibold btn-glow whitespace-nowrap"
                  >
                    <ScanEye className="w-3.5 h-3.5" />
                    Scan &amp; Find
                  </button>
                  <button
                    onClick={() => setTab('report-lost')}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    + Report Lost
                  </button>
                  <button
                    onClick={() => setTab('discover')}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium whitespace-nowrap"
                  >
                    Explore Found
                  </button>
                  <button
                    onClick={() => setTab('report-found')}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium whitespace-nowrap"
                  >
                    + Report Found
                  </button>
                </div>
              </div>

              {error && (
                <div className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}

              {/* 6 Animated KPI Stats */}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                {[
                  { label: 'Total Lost Items', value: data?.stats.totalLost ?? 0, suffix: '' },
                  { label: 'Total Found Items', value: data?.stats.totalFound ?? 0, suffix: '' },
                  { label: 'AI Matches', value: data?.stats.potentialMatches ?? 0, suffix: '' },
                  { label: 'Successful Recoveries', value: data?.stats.recoveredItems ?? 0, suffix: '' },
                  { label: 'Pending Claims', value: data?.stats.pendingVerification ?? 0, suffix: '' },
                  { label: 'Recovery Rate', value: data?.stats.recoverySuccessRatePct ?? 0, suffix: '%' },
                ].map((stat, idx) => (
                  <motion.div
                    key={stat.label}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.05 }}
                    className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70"
                  >
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-1.5">{stat.label}</p>
                    <p className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                      {loading ? '—' : <AnimatedNumber value={stat.value} suffix={stat.suffix} />}
                    </p>
                  </motion.div>
                ))}
              </div>

              {/* Charts Row 1: Pipeline Funnel + Weekly Lost/Found Trends */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6">
                  <div className="flex items-center justify-between mb-6">
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        Recovery Pipeline Funnel
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Live counts from your PostgreSQL records
                      </p>
                    </div>
                    <Activity className="w-4 h-4 text-slate-400" />
                  </div>

                  <div className="h-48 flex items-end justify-between gap-4 pt-4 px-2">
                    {chartBars.map((bar) => {
                      const heightPct = Math.max(8, Math.round((bar.value / maxBar) * 100));
                      return (
                        <div key={bar.label} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                          <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                            {bar.value}
                          </span>
                          <motion.div
                            initial={{ scaleY: 0 }}
                            animate={{ scaleY: 1 }}
                            transition={{ duration: 0.35 }}
                            style={{
                              height: `${heightPct}%`,
                              backgroundColor: bar.color,
                              transformOrigin: 'bottom',
                            }}
                            className="w-full max-w-[52px] rounded-t-lg opacity-90"
                          />
                          <span className="text-xs text-slate-500 dark:text-slate-400">{bar.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Weekly Lost vs Found Trend Chart */}
                <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6">
                  <div className="flex items-center justify-between mb-6">
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        Weekly Reporting Trends (7 Days)
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Lost (blue) vs Found (cyan) daily intake volume
                      </p>
                    </div>
                    <BarChart3 className="w-4 h-4 text-slate-400" />
                  </div>

                  <div className="h-48 flex items-end justify-between gap-3 pt-4 px-1">
                    {weeklyTrends.map((d) => {
                      const lostPct = d.lost === 0 ? 4 : Math.max(10, Math.round((d.lost / maxWeekly) * 100));
                      const foundPct = d.found === 0 ? 4 : Math.max(10, Math.round((d.found / maxWeekly) * 100));
                      return (
                        <div key={d.date} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                          <div className="flex items-end gap-1 h-full w-full justify-center">
                            <motion.div
                              initial={{ scaleY: 0 }}
                              animate={{ scaleY: 1 }}
                              transition={{ duration: 0.35 }}
                              title={`Lost: ${d.lost}`}
                              style={{ height: `${lostPct}%`, transformOrigin: 'bottom' }}
                              className="w-3 rounded-t bg-blue-600/90"
                            />
                            <motion.div
                              initial={{ scaleY: 0 }}
                              animate={{ scaleY: 1 }}
                              transition={{ duration: 0.35 }}
                              title={`Found: ${d.found}`}
                              style={{ height: `${foundPct}%`, transformOrigin: 'bottom' }}
                              className="w-3 rounded-t bg-cyan-500/90"
                            />
                          </div>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {d.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Charts Row 2: Monthly Recovery Trends + Category & Hotspot Intelligence */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6">
                  <div className="flex items-center justify-between mb-5">
                    <div>
                      <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        Monthly Recovery Trends
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        6-month reported vs returned items
                      </p>
                    </div>
                    <TrendingUp className="w-4 h-4 text-slate-400" />
                  </div>

                  <div className="space-y-3">
                    {monthlyTrends.map((m) => (
                      <div key={m.month} className="text-xs space-y-1">
                        <div className="flex justify-between font-mono tabular-nums">
                          <span className="text-slate-700 dark:text-slate-300">{m.label}</span>
                          <span className="text-slate-500">
                            {m.reported} reported · {m.recovered} recovered
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
                          <div
                            className="h-full bg-blue-600"
                            style={{ width: `${Math.round((m.reported / maxMonthly) * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 space-y-4">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Category Distribution &amp; Hotspots
                  </h2>
                  {(data?.charts?.categoryDistribution || []).length === 0 ? (
                    <p className="text-xs text-slate-500 py-6">
                      Submit lost or found reports to chart category breakdowns and campus hotspots.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {(data?.charts?.categoryDistribution || []).map((c) => {
                        const total = c.lost + c.found;
                        return (
                          <div key={c.category} className="text-xs space-y-1">
                            <div className="flex justify-between">
                              <span className="text-slate-700 dark:text-slate-300">{c.category}</span>
                              <span className="font-mono tabular-nums text-slate-500">{total}</span>
                            </div>
                            <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div
                                className="h-full bg-cyan-500 rounded-full"
                                style={{ width: `${Math.min(100, total * 20)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                      {(data?.charts?.locationHotspots || []).length > 0 && (
                        <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                          <p className="text-[11px] font-mono uppercase text-slate-500 mb-2">
                            Top Zones
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {(data?.charts?.locationHotspots || []).map((z) => (
                              <span
                                key={z.zone}
                                className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-300"
                              >
                                {z.zone}: {z.total}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Live Notifications Preview */}
                <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        Live Alerts
                      </h2>
                      <button
                        onClick={() => setTab('notifications')}
                        className="text-xs text-blue-600 dark:text-cyan-400 hover:underline"
                      >
                        View all
                      </button>
                    </div>

                    {(data?.notifications || []).length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                        No notifications yet. Real-time alerts appear here when matches trigger.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {(data?.notifications || []).slice(0, 3).map((n) => (
                          <div
                            key={n.id}
                            onClick={() => markNotificationRead(n.id)}
                            className={`p-3 rounded-lg border text-xs cursor-pointer transition-colors ${
                              n.is_read
                                ? 'border-slate-200 dark:border-slate-800 text-slate-500'
                                : 'border-blue-300 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/20 text-slate-900 dark:text-white'
                            }`}
                          >
                            <p className="font-semibold mb-0.5 truncate">{n.title}</p>
                            <p className="line-clamp-2 opacity-85">{n.message}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Potential Matches & Recovery Requests Summary Row */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Potential Matches
                    </h2>
                    <button
                      onClick={() => setTab('matching')}
                      className="text-xs text-blue-600 dark:text-cyan-400 hover:underline"
                    >
                      Open Smart Matching
                    </button>
                  </div>
                  {(data?.matches || []).length === 0 ? (
                    <p className="text-xs text-slate-500 py-4">
                      No candidate matches yet. Submit a report or run Scan &amp; Find.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {(data?.matches || []).slice(0, 3).map((m) => (
                        <div
                          key={m.id}
                          onClick={() => setTab('matching')}
                          className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between gap-3 cursor-pointer hover:border-blue-400/50 transition-colors text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white truncate">
                              {m.explanation}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                              Status: {m.status.replace(/_/g, ' ')}
                            </p>
                          </div>
                          <span className="font-mono text-sm font-bold text-blue-600 dark:text-cyan-400 shrink-0 tabular-nums">
                            {m.overall_score}%
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Recovery Requests
                    </h2>
                    <button
                      onClick={() => setTab('tracking')}
                      className="text-xs text-blue-600 dark:text-cyan-400 hover:underline"
                    >
                      Track QR Passes
                    </button>
                  </div>
                  {(data?.recoveryRequests || []).length === 0 ? (
                    <p className="text-xs text-slate-500 py-4">
                      No active recovery appointments. Verified claims appear here with QR pickup passes.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {(data?.recoveryRequests || []).slice(0, 3).map((rr) => (
                        <div
                          key={rr.id}
                          onClick={() => setTab('matching')}
                          className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between gap-3 cursor-pointer hover:border-blue-400/50 transition-colors text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white truncate">
                              {rr.pickup_location}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                              PIN: {rr.handover_code} · {rr.status.replace(/_/g, ' ')}
                            </p>
                          </div>
                          <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400 shrink-0">
                            {rr.scheduled_at ? new Date(rr.scheduled_at).toLocaleDateString() : 'Schedule'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Recent Activity Ledger */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-4">
                  Recent Activity
                </h2>
                {(data?.activities || []).length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No activity logged yet. Submit a lost or found report to begin.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {(data?.activities || []).slice(0, 6).map((act) => (
                      <div key={act.id} className="py-3 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {act.action.replace(/_/g, ' ')}
                          </span>{' '}
                          <span className="text-slate-500">· {act.entity_type}</span>
                        </div>
                        <span className="font-mono tabular-nums text-slate-500">
                          {new Date(act.created_at).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <Suspense fallback={<WorkspaceTabFallback />}>
            {tab === 'visual-search' && (
              <VisualSearchView
                initialQuery={visualSearchSeed}
                onGoToReportLost={() => setTab('report-lost')}
              />
            )}

            {tab === 'discover' && (
              <FoundDiscoveryView
                myLostItems={data?.lostItems || []}
                onClaimInitiated={() => {
                  void loadDashboard();
                  setTab('matching');
                }}
              />
            )}

            {tab === 'report-lost' && (
              <ReportFormView
                mode="lost"
                onCompleted={(matchesCreated) => {
                  setToast(
                    matchesCreated > 0
                      ? `Lost report saved and ${matchesCreated} potential match(es) identified.`
                      : 'Lost report saved and analyzed by FindIt AI agents.',
                  );
                  loadDashboard();
                  setTab(matchesCreated > 0 ? 'matching' : 'tracking');
                }}
              />
            )}

            {tab === 'report-found' && (
              <ReportFormView
                mode="found"
                onCompleted={(matchesCreated) => {
                  setToast(
                    matchesCreated > 0
                      ? `Found submission saved and matched against ${matchesCreated} lost report(s).`
                      : 'Found submission saved and indexed by FindIt AI.',
                  );
                  loadDashboard();
                  setTab(matchesCreated > 0 ? 'matching' : 'tracking');
                }}
              />
            )}

            {tab === 'matching' && <SmartMatchingView />}

            {tab === 'tracking' && (
              <ItemTrackingView
                lostItems={data?.lostItems || []}
                foundItems={data?.foundItems || []}
                onGoToMatches={() => setTab('matching')}
              />
            )}
          </Suspense>

          {tab === 'notifications' && (
            <div className="max-w-3xl space-y-4">
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                Real-Time Notifications
              </h1>
              {(data?.notifications || []).length === 0 ? (
                <div className="p-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 text-center text-sm text-slate-500">
                  No notifications yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {(data?.notifications || []).map((n) => (
                    <div
                      key={n.id}
                      onClick={() => markNotificationRead(n.id)}
                      className={`p-5 rounded-xl border cursor-pointer transition-colors ${
                        n.is_read
                          ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50'
                          : 'border-blue-400 dark:border-cyan-500/60 bg-blue-50/40 dark:bg-blue-950/20'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-mono uppercase text-blue-600 dark:text-cyan-400">
                          {n.type.replace(/_/g, ' ')}
                        </span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {new Date(n.created_at).toLocaleString()}
                        </span>
                      </div>
                      <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white mb-1">
                        {n.title}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {n.message}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <Suspense fallback={<WorkspaceTabFallback />}>
            {tab === 'agents' && <AgentMonitorView />}
            {tab === 'campus' && <CampusIntelligenceView />}
            {tab === 'admin' && <AdminDashboardView />}
          </Suspense>

          {tab === 'profile' && (
            <div className="max-w-2xl space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <UserIcon className="w-6 h-6 text-blue-600 dark:text-cyan-400" />
                  Profile &amp; Contact Settings
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Manage your campus profile details and preferred recovery contact channel in PostgreSQL.
                </p>
              </div>

              {profileError && (
                <div className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                  {profileError}
                </div>
              )}

              {profileNotice && (
                <div className="p-4 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{profileNotice}</span>
                </div>
              )}

              <form
                onSubmit={handleSaveProfile}
                className="rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel p-6 space-y-4 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={profName}
                      onChange={(e) => setProfName(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/90 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Email Address (Verified)
                    </label>
                    <input
                      type="email"
                      disabled
                      value={profile?.email || user?.email || ''}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-500 cursor-not-allowed"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Department / Campus Unit
                    </label>
                    <input
                      type="text"
                      value={profDept}
                      onChange={(e) => setProfDept(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/90 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Primary Campus Zone
                    </label>
                    <select
                      value={profZone}
                      onChange={(e) => setProfZone(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/90 text-slate-900 dark:text-white"
                    >
                      {CAMPUS_ZONES.map((z) => (
                        <option key={z.name} value={z.name}>
                          {z.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Phone (Optional)
                    </label>
                    <input
                      type="tel"
                      value={profPhone}
                      onChange={(e) => setProfPhone(e.target.value)}
                      placeholder="+1 (555) 000-0000"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/90 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Preferred Contact Method
                    </label>
                    <select
                      value={profPref}
                      onChange={(e) => setProfPref(e.target.value as 'in_app' | 'email' | 'phone')}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/90 text-slate-900 dark:text-white"
                    >
                      <option value="in_app">In-App Relay (Private)</option>
                      <option value="email">Campus Email</option>
                      <option value="phone">Phone / SMS</option>
                    </select>
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-between">
                  <span className="font-mono text-[11px] text-slate-500">
                    Role: <strong className="uppercase text-slate-900 dark:text-white">{profile?.role || 'student'}</strong>
                  </span>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 text-white font-semibold text-xs disabled:opacity-50"
                  >
                    {savingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {savingProfile ? 'Saving...' : 'Save Profile Settings'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
