import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  ChevronDown,
  Compass,
  Cpu,
  Lock,
  MapPin,
  Moon,
  QrCode,
  ScanEye,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Wrench,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';

export type LandingTargetTab = 'dashboard' | 'visual-search' | 'report-lost' | 'discover';

interface LandingPageProps {
  onNavigateAuth: (mode?: 'signin' | 'signup', targetTab?: LandingTargetTab) => void;
  onNavigateApp: (targetTab?: LandingTargetTab) => void;
  onOpenSetupGuide: () => void;
}

interface PublicMetrics {
  configured: boolean;
  totalReports: number;
  recoveredCount: number;
  activeMatches: number;
  agentTasksCompleted: number;
}

const FAQS = [
  {
    q: 'How does FindIt AI prevent false or fraudulent ownership claims?',
    a: 'A high AI match score never releases an item automatically. The Ownership Verification Agent generates blind questions from private attributes hidden from claimants, scores responses without exposing ground-truth facts, and escalates high-value or borderline claims to administrators before issuing a QR handover code.',
  },
  {
    q: 'Are uploaded photos and ID card details kept private?',
    a: 'Yes. All images are uploaded into private Supabase Storage buckets with MIME and binary signature validation, served only via short-lived signed URLs to authorized users. OCR summaries redact sensitive numbers, emails, and IDs.',
  },
  {
    q: 'What happens if an item is missing a photograph?',
    a: 'Our multi-factor matching engine dynamically normalizes weights across available signals (description semantics, category, campus zone proximity, and time compatibility) and explicitly discloses missing signals in every match breakdown.',
  },
  {
    q: 'How are database records and admin operations protected?',
    a: 'PostgreSQL Row Level Security (RLS) isolates every user’s private reports and verification responses, while server-side role verification ensures administrative actions are restricted to verified administrators and logged to an audit trail.',
  },
];

const PARTICLES = [
  { left: '8%', top: '18%', delay: 0, size: 4 },
  { left: '22%', top: '72%', delay: 1.2, size: 3 },
  { left: '37%', top: '28%', delay: 0.6, size: 5 },
  { left: '54%', top: '82%', delay: 1.8, size: 3 },
  { left: '68%', top: '22%', delay: 0.9, size: 4 },
  { left: '84%', top: '64%', delay: 1.4, size: 5 },
  { left: '92%', top: '34%', delay: 0.3, size: 3 },
];

export function FindItLogo({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const dim = size === 'sm' ? 'w-7 h-7' : 'w-8 h-8';
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <span
        className={`relative ${dim} rounded-xl bg-gradient-to-br from-blue-600 via-cyan-500 to-violet-600 p-[1px] shadow-md shadow-blue-500/25`}
      >
        <span className="w-full h-full rounded-[11px] bg-slate-950/90 flex items-center justify-center relative overflow-hidden">
          <ScanEye className="w-4 h-4 text-cyan-300 relative z-10" />
          <motion.span
            aria-hidden="true"
            animate={{ opacity: [0.25, 0.8, 0.25] }}
            transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute inset-0 bg-gradient-to-tr from-blue-500/20 via-cyan-400/20 to-violet-500/25"
          />
        </span>
      </span>
      <span className="font-display text-lg font-bold tracking-tight bg-gradient-to-r from-slate-900 via-blue-700 to-cyan-700 dark:from-white dark:via-cyan-100 dark:to-blue-300 bg-clip-text text-transparent">
        FindIt AI
      </span>
    </span>
  );
}

export function LandingPage({
  onNavigateAuth,
  onNavigateApp,
  onOpenSetupGuide,
}: LandingPageProps) {
  const { theme, toggleTheme } = useTheme();
  const { user, health } = useAuth();
  const [metrics, setMetrics] = useState<PublicMetrics>({
    configured: false,
    totalReports: 0,
    recoveredCount: 0,
    activeMatches: 0,
    agentTasksCompleted: 0,
  });
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [heroImgError, setHeroImgError] = useState(false);

  useEffect(() => {
    fetch('/api/public/metrics')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setMetrics(data);
      })
      .catch(() => {});
  }, []);

  const handlePrimaryReportLost = () => {
    if (user) {
      onNavigateApp('report-lost');
    } else {
      onNavigateAuth('signin', 'report-lost');
    }
  };

  const handleExploreFound = () => {
    if (user) {
      onNavigateApp('discover');
    } else {
      onNavigateAuth('signin', 'discover');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#050814] dark:text-slate-100 transition-colors duration-200 relative overflow-x-hidden">
      {/* Subtle Ambient Midnight Orbs & Floating Particles */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0" aria-hidden="true">
        <div className="absolute -top-32 -left-24 w-[480px] h-[480px] rounded-full bg-blue-600/15 dark:bg-blue-600/20 blur-[120px] animate-float-orb" />
        <div
          className="absolute top-1/3 -right-32 w-[440px] h-[440px] rounded-full bg-cyan-500/12 dark:bg-cyan-500/15 blur-[130px] animate-float-orb"
          style={{ animationDelay: '2.5s' }}
        />
        <div
          className="absolute bottom-0 left-1/3 w-[420px] h-[420px] rounded-full bg-violet-600/10 dark:bg-violet-600/18 blur-[130px] animate-float-orb"
          style={{ animationDelay: '5s' }}
        />
        {PARTICLES.map((p, idx) => (
          <motion.span
            key={idx}
            style={{ left: p.left, top: p.top, width: p.size, height: p.size }}
            animate={{ y: [0, -16, 0], opacity: [0.18, 0.65, 0.18] }}
            transition={{ duration: 5 + idx * 0.7, delay: p.delay, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute rounded-full bg-cyan-400/50 dark:bg-cyan-300/60"
          />
        ))}
      </div>

      {/* Sticky Glass Navigation */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800/80 glass-panel">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <a href="#home" className="shrink-0">
            <FindItLogo />
          </a>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <a href="#home" className="hover:text-blue-600 dark:hover:text-cyan-300 transition-colors">
              Home
            </a>
            <a href="#how-it-works" className="hover:text-blue-600 dark:hover:text-cyan-300 transition-colors">
              How It Works
            </a>
            <a href="#features" className="hover:text-blue-600 dark:hover:text-cyan-300 transition-colors">
              Features
            </a>
            <a href="#about" className="hover:text-blue-600 dark:hover:text-cyan-300 transition-colors">
              About
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {user ? (
              <button
                onClick={() => onNavigateApp('dashboard')}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 text-white btn-glow transition-all whitespace-nowrap"
              >
                Open Workspace
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <>
                <button
                  onClick={() => onNavigateAuth('signin')}
                  className="px-3.5 py-2 text-sm font-medium rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap"
                >
                  Login
                </button>
                <button
                  onClick={() => onNavigateAuth('signup')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-xl bg-gradient-to-r from-blue-600 via-blue-600 to-cyan-500 text-white btn-glow transition-all whitespace-nowrap"
                >
                  Get Started
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="home" className="relative z-10">
        {/* Futuristic Hero Section */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-12 sm:pt-16 pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 space-y-6"
            >
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-blue-500/30 dark:border-cyan-400/30 bg-blue-500/10 dark:bg-cyan-500/10 text-xs font-medium text-blue-700 dark:text-cyan-300">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Five-Agent Campus Recovery · Vision, Semantics &amp; QR Verification</span>
              </div>

              <h1
                className="font-display font-extrabold tracking-tight text-slate-900 dark:text-white leading-[1.05]"
                style={{ fontSize: 'clamp(2.4rem, 4.6vw, 4rem)', textWrap: 'balance' }}
              >
                Lost Something?{' '}
                <span className="bg-gradient-to-r from-blue-600 via-cyan-400 to-violet-500 bg-clip-text text-transparent">
                  Let AI Find It.
                </span>
              </h1>

              <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                An intelligent campus lost-and-found platform powered by multimodal image analysis, semantic description matching, blind ownership verification, and QR-secured recovery handovers.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <button
                  onClick={handlePrimaryReportLost}
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-gradient-to-r from-blue-600 via-blue-600 to-cyan-500 text-white font-semibold text-sm btn-glow active:scale-[0.99] transition-all whitespace-nowrap"
                >
                  Report Lost Item
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  onClick={handleExploreFound}
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl border border-slate-300 dark:border-slate-700/90 bg-white/70 dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-800/80 text-slate-800 dark:text-slate-100 font-semibold text-sm transition-colors whitespace-nowrap"
                >
                  <Search className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                  Explore Found Items
                </button>
              </div>

              {health && !health.ok && (
                <div className="p-3.5 rounded-xl border border-amber-300/80 dark:border-amber-700/60 bg-amber-50/80 dark:bg-amber-950/35 flex items-center justify-between gap-4">
                  <p className="text-xs text-amber-900 dark:text-amber-200">
                    Backend status: <span className="font-mono font-semibold">{health.status}</span>
                    {health.missingEnvVars.length > 0 &&
                      ` · Missing: ${health.missingEnvVars.join(', ')}`}
                  </p>
                  <button
                    onClick={onOpenSetupGuide}
                    className="text-xs font-semibold text-amber-800 dark:text-amber-300 underline underline-offset-4 whitespace-nowrap shrink-0"
                  >
                    View Diagnostics
                  </button>
                </div>
              )}
            </motion.div>

            {/* Interactive Illustrative Scanner Card (Explicitly labeled as illustrative preview) */}
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6"
            >
              <div className="rounded-2xl border border-slate-200/80 dark:border-cyan-500/25 bg-slate-950 shadow-2xl shadow-blue-950/25 overflow-hidden relative">
                <div className="px-4 py-3 border-b border-slate-800/90 flex items-center justify-between text-xs bg-slate-900/80">
                  <div className="flex items-center gap-2 text-cyan-300 font-mono">
                    <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
                    <span>AI Vision &amp; Matching Preview</span>
                  </div>
                  <span className="font-mono text-[10px] uppercase tracking-wider px-2 py-0.5 rounded border border-violet-500/40 bg-violet-500/15 text-violet-300">
                    Illustrative Demo
                  </span>
                </div>

                <div className="relative aspect-[16/10] bg-slate-900 overflow-hidden">
                  {!heroImgError ? (
                    <img
                      src="/src/assets/images/feature_vision_scan_1796891194473.jpg"
                      alt="Illustrative AI vision scan of campus electronics and accessories"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgError(true)}
                      className="w-full h-full object-cover opacity-85"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-slate-900 via-blue-950 to-violet-950 flex items-center justify-center">
                      <ScanEye className="w-14 h-14 text-cyan-400" />
                    </div>
                  )}

                  {/* Animated Scanning Laser Beam */}
                  <div
                    aria-hidden="true"
                    className="absolute inset-x-0 h-[2px] bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_18px_3px_rgba(34,211,238,0.75)] animate-scan-beam"
                  />

                  {/* Subtle HUD Reticle Corners */}
                  <div className="absolute inset-4 pointer-events-none border border-cyan-400/20 rounded-xl" />

                  <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-slate-950 via-slate-950/85 to-transparent">
                    <div className="grid grid-cols-3 gap-2 text-[11px] font-mono">
                      <div className="p-2.5 rounded-lg border border-slate-800 bg-slate-900/85 text-slate-200">
                        <span className="text-slate-400 block text-[10px]">AGENT 01</span>
                        <span className="text-cyan-300">Vision + Redacted OCR</span>
                      </div>
                      <div className="p-2.5 rounded-lg border border-slate-800 bg-slate-900/85 text-slate-200">
                        <span className="text-slate-400 block text-[10px]">AGENT 02 &amp; 04</span>
                        <span className="text-blue-300">Semantic + Geo-Time</span>
                      </div>
                      <div className="p-2.5 rounded-lg border border-slate-800 bg-slate-900/85 text-slate-200">
                        <span className="text-slate-400 block text-[10px]">AGENT 03 &amp; 05</span>
                        <span className="text-violet-300">Blind QA + QR Pass</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>

          {/* Live Database KPI Strip (100% Real Backend Data Only) */}
          <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800/90 rounded-2xl glass-panel divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800/80">
            <div className="p-6">
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">Submitted Reports</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {metrics.configured ? metrics.totalReports : '—'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {metrics.configured ? 'Live lost & found ledger' : 'Connect database to load'}
              </p>
            </div>
            <div className="p-6">
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">AI Matches Evaluated</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {metrics.configured ? metrics.activeMatches : '—'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Multi-factor scoring engine
              </p>
            </div>
            <div className="p-6">
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">Verified Recoveries</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {metrics.configured ? metrics.recoveredCount : '—'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                QR handover receipts issued
              </p>
            </div>
            <div className="p-6">
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">Agent Tasks Executed</p>
              <p className="font-mono text-2xl font-bold tabular-nums text-blue-600 dark:text-cyan-400">
                {metrics.configured ? metrics.agentTasksCompleted : '—'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Audited backend executions
              </p>
            </div>
          </div>
        </section>

        {/* How It Works — 3 Steps */}
        <section id="how-it-works" className="border-t border-slate-200/80 dark:border-slate-800/80 py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="max-w-2xl mb-12">
              <p className="font-mono text-xs uppercase tracking-wider text-blue-600 dark:text-cyan-400 mb-2">
                Three-Step Recovery Pipeline
              </p>
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white mb-3">
                How FindIt AI Reunites Items Safely
              </h2>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Every report triggers real-time backend analysis—without exposing private photos, personal IDs, or hidden ownership clues.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                {
                  step: '01',
                  title: 'Scan or Report in Seconds',
                  desc: 'Upload photos or speak naturally in English, Telugu, or Hindi. Private images are scanned with MIME/binary checks and redacted OCR.',
                  icon: ScanEye,
                  accent: 'from-blue-600 to-cyan-500',
                },
                {
                  step: '02',
                  title: 'Five-Agent Matching & Proximity',
                  desc: 'Agents compare visual embeddings, descriptions, campus zone coordinates, and time windows while detecting duplicate reports.',
                  icon: Cpu,
                  accent: 'from-cyan-500 to-violet-500',
                },
                {
                  step: '03',
                  title: 'Blind Verification & QR Handover',
                  desc: 'Claimants answer private verification questions before receiving a 6-digit PIN and QR pass confirmed at the campus desk.',
                  icon: QrCode,
                  accent: 'from-violet-600 to-blue-600',
                },
              ].map((item, idx) => {
                const Icon = item.icon;
                return (
                  <motion.div
                    key={item.step}
                    initial={{ opacity: 0, y: 12 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.2 }}
                    transition={{ delay: idx * 0.08 }}
                    whileHover={{ y: -4 }}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel p-6 flex flex-col justify-between transition-shadow hover:shadow-xl hover:shadow-blue-500/10"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-5">
                        <span
                          className={`w-10 h-10 rounded-xl bg-gradient-to-br ${item.accent} flex items-center justify-center text-white shadow-md`}
                        >
                          <Icon className="w-5 h-5" />
                        </span>
                        <span className="font-mono text-xs text-slate-400">STEP {item.step}</span>
                      </div>
                      <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white mb-2">
                        {item.title}
                      </h3>
                      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {item.desc}
                      </p>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Features & Five Agents */}
        <section id="features" className="border-t border-slate-200/80 dark:border-slate-800/80 py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-12">
            <div className="max-w-2xl">
              <p className="font-mono text-xs uppercase tracking-wider text-blue-600 dark:text-cyan-400 mb-2">
                Autonomous Architecture
              </p>
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white mb-3">
                Five Specialized AI Agents + Campus Capabilities
              </h2>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                AI similarity scores never auto-release property. Every match passes through blind verification, fraud screening, and RLS-enforced authorization.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
              {[
                {
                  num: '01',
                  name: 'Image Intelligence',
                  icon: ScanEye,
                  desc: 'Extracts color, brand, and visual vectors while redacting sensitive document text.',
                },
                {
                  num: '02',
                  name: 'Semantic Matching',
                  icon: Sparkles,
                  desc: 'Ranks candidates using weighted visual, semantic, category, and location signals.',
                },
                {
                  num: '03',
                  name: 'Ownership Verification',
                  icon: ShieldCheck,
                  desc: 'Generates hidden-detail challenges and escalates high-value or risky claims.',
                },
                {
                  num: '04',
                  name: 'Location & Time',
                  icon: MapPin,
                  desc: 'Evaluates Haversine zone proximity, time windows, and recovery desk routing.',
                },
                {
                  num: '05',
                  name: 'Recovery Coordinator',
                  icon: Lock,
                  desc: 'Dispatches live notifications, QR handover passes, and tamper-evident receipts.',
                },
              ].map((agent) => {
                const Icon = agent.icon;
                return (
                  <motion.div
                    key={agent.num}
                    whileHover={{ y: -4 }}
                    className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel hover:border-blue-500/40 dark:hover:border-cyan-400/40 transition-all flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-4">
                        <span className="font-mono text-xs font-semibold text-blue-600 dark:text-cyan-400">
                          Agent {agent.num}
                        </span>
                        <Icon className="w-4 h-4 text-slate-500 dark:text-cyan-300" />
                      </div>
                      <h3 className="font-display font-semibold text-slate-900 dark:text-white mb-2">
                        {agent.name}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {agent.desc}
                      </p>
                    </div>
                  </motion.div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                {
                  icon: Search,
                  title: 'Scan & Find Visual Search',
                  text: 'Drag-and-drop or capture a photo with your camera to search across open found intake and detect duplicate reports.',
                },
                {
                  icon: Compass,
                  title: 'Interactive Campus Hotspot Map',
                  text: 'Pin lost and found reports by building zone, check desk recovery hubs, and inspect live turnaround analytics.',
                },
                {
                  icon: ShieldCheck,
                  title: 'Private Buckets & Strict RLS',
                  text: 'Signed URLs expire automatically and PostgreSQL RLS ensures claimants never see private verification answers.',
                },
              ].map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.title}
                    className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white/60 dark:bg-slate-900/50 flex items-start gap-3.5"
                  >
                    <Icon className="w-5 h-5 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
                    <div>
                      <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white mb-1">
                        {feat.title}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {feat.text}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* About & Transparency Section (Zero fabricated testimonials) */}
        <section id="about" className="border-t border-slate-200/80 dark:border-slate-800/80 py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            <div className="lg:col-span-6 space-y-4">
              <p className="font-mono text-xs uppercase tracking-wider text-blue-600 dark:text-cyan-400">
                About FindIt AI
              </p>
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                Built for Campus Security, Privacy, and Verifiable Handovers
              </h2>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                FindIt AI replaces fragmented lost-and-found emails and spreadsheets with an audited full-stack workflow backed by Supabase PostgreSQL, Row Level Security, private object storage, Realtime subscriptions, and server-side Gemini intelligence.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  onClick={handlePrimaryReportLost}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
                >
                  Report Lost Item
                </button>
                <button
                  onClick={onOpenSetupGuide}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  Inspect Live Diagnostics
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 space-y-3">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div
                    key={item.q}
                    className="rounded-xl border border-slate-200 dark:border-slate-800/90 glass-panel px-5 py-4"
                  >
                    <button
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="w-full flex items-center justify-between text-left gap-4"
                    >
                      <span className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <p className="mt-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed pr-6">
                        {item.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Professional Footer */}
      <footer className="relative z-10 border-t border-slate-200/80 dark:border-slate-800/80 py-10 glass-panel">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-center justify-between gap-6 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <FindItLogo size="sm" />
            <span>·</span>
            <span>Future-Ready Campus Lost &amp; Found Platform</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-6">
            <a href="#home" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Home
            </a>
            <a href="#how-it-works" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              How It Works
            </a>
            <a href="#features" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Features
            </a>
            <a href="#about" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              About
            </a>
            <button
              onClick={onOpenSetupGuide}
              className="hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              System Diagnostics
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
