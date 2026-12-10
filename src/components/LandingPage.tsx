import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  ChevronDown,
  Lock,
  MapPin,
  Moon,
  QrCode,
  ScanEye,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';

interface LandingPageProps {
  onNavigateAuth: (mode?: 'signin' | 'signup') => void;
  onNavigateApp: () => void;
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
    a: 'A high AI match score never releases an item automatically. Agent 3 generates blind verification questions from private attributes hidden from claimants, scores responses without exposing ground-truth facts, and escalates high-value or borderline claims to campus administrators before issuing a QR handover code.',
  },
  {
    q: 'Are uploaded photos and ID card details kept private?',
    a: 'Yes. All images are stored in private Supabase Storage buckets with MIME and binary signature checks, accessed only via short-lived signed URLs for authorized participants. OCR outputs automatically redact sensitive numbers, emails, and ID digits.',
  },
  {
    q: 'What happens if an item is missing a photograph?',
    a: 'Our multi-factor matching engine dynamically normalizes weights across available signals (description semantics, category, campus zone proximity, and time compatibility) and explicitly discloses any missing signals in the match breakdown.',
  },
  {
    q: 'How do multiple campuses or organizations deploy FindIt AI?',
    a: 'Every user profile and record carries an institution scope, role-based access control (student, staff, admin), and Row Level Security policies so departments and campuses can operate independent recovery hubs on a single database.',
  },
];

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
  const [visionImgError, setVisionImgError] = useState(false);
  const [lockerImgError, setLockerImgError] = useState(false);
  const [avatarImgError, setAvatarImgError] = useState(false);

  useEffect(() => {
    fetch('/api/public/metrics')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setMetrics(data);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#070B14] dark:text-slate-100 transition-colors duration-200">
      {/* Top Bar Contract: strictly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/90 dark:bg-[#070B14]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            FindIt AI
          </a>

          <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a
              href="#how-it-works"
              className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <a
              href="#agents"
              className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Five Agents
            </a>
            <a
              href="#matching"
              className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Matching Engine
            </a>
            <a
              href="#faq"
              className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              FAQ
            </a>
          </nav>

          <div className="shrink-0">
            {user ? (
              <button
                onClick={onNavigateApp}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                Open Workspace
              </button>
            ) : (
              <button
                onClick={() => onNavigateAuth('signin')}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero Section */}
        <section className="max-w-7xl mx-auto px-6 pt-14 pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 flex flex-col justify-between py-2"
            >
              <div>
                <p className="text-xs font-medium tracking-wide text-blue-600 dark:text-cyan-400 mb-4">
                  Autonomous Campus Recovery · Multimodal Vision &amp; Verification
                </p>
                <h1
                  className="font-display font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08] mb-6"
                  style={{ fontSize: 'clamp(2.25rem, 4vw, 3.6rem)', textWrap: 'balance' }}
                >
                  Reunite lost belongings with verified owners automatically.
                </h1>
                <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl mb-8">
                  Replace scattered spreadsheets and group chats with five specialized AI agents that analyze item photos, match semantic descriptions, verify hidden ownership clues, and coordinate QR-secured handovers.
                </p>
              </div>

              <div className="space-y-6">
                <div className="flex flex-wrap items-center gap-4">
                  <button
                    onClick={() => (user ? onNavigateApp() : onNavigateAuth('signup'))}
                    className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium text-sm transition-colors whitespace-nowrap shrink-0"
                  >
                    {user ? 'Go to Dashboard' : 'Create Campus Account'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <a
                    href="#how-it-works"
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/60 font-medium text-sm transition-colors whitespace-nowrap shrink-0"
                  >
                    Inspect Workflow
                  </a>
                </div>

                {health && !health.ok && (
                  <div className="p-3.5 rounded-lg border border-amber-300/70 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/30 flex items-center justify-between gap-4">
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
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-6 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 relative min-h-[320px]"
            >
              {!heroImgError ? (
                <img
                  src="/src/assets/images/hero_campus_hub_1796891195640.jpg"
                  alt="University student union and digital recovery hub at twilight"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgError(true)}
                  className="w-full h-full object-cover min-h-[320px]"
                />
              ) : (
                <div className="w-full h-full min-h-[320px] bg-gradient-to-br from-slate-900 via-blue-950 to-slate-950 flex items-center justify-center p-8">
                  <ScanEye className="w-12 h-12 text-cyan-400" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent flex items-end p-6">
                <div className="text-white">
                  <p className="text-xs text-cyan-300 font-medium mb-1">
                    Campus Operations Hub · Real-Time Recovery Pipeline
                  </p>
                  <p className="text-sm text-slate-200 max-w-md">
                    Coordinating lost &amp; found intake across libraries, engineering quads, student unions, and smart lockers.
                  </p>
                </div>
              </div>
            </motion.div>
          </div>

          {/* Full-width 4-column live database KPI strip */}
          <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900/70 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="p-6">
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">Submitted Reports</p>
              <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {metrics.configured ? metrics.totalReports : '—'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {metrics.configured ? 'Live lost & found ledger' : 'Connect Supabase to track'}
              </p>
            </div>
            <div className="p-6">
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">AI Matches Evaluated</p>
              <p className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {metrics.configured ? metrics.activeMatches : '—'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                5-factor weighted scoring
              </p>
            </div>
            <div className="p-6">
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">Verified Recoveries</p>
              <p className="font-mono text-2xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {metrics.configured ? metrics.recoveredCount : '—'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                QR handover receipts issued
              </p>
            </div>
            <div className="p-6">
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">Agent Tasks Executed</p>
              <p className="font-mono text-2xl font-semibold tabular-nums text-blue-600 dark:text-cyan-400">
                {metrics.configured ? metrics.agentTasksCompleted : '—'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Audited backend executions
              </p>
            </div>
          </div>
        </section>

        {/* How It Works & Asymmetric Feature Bento */}
        <section id="how-it-works" className="border-t border-slate-200 dark:border-slate-800/80 py-20">
          <div className="max-w-7xl mx-auto px-6">
            <div className="max-w-2xl mb-12">
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white mb-3">
                01. Structured Intake to Verified Handover
              </h2>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Every submission initiates an audited backend pipeline—never relying on manual forum scanning or unverified claim messages.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 overflow-hidden flex flex-col">
                <div className="aspect-[16/9] bg-slate-900 overflow-hidden">
                  {!visionImgError ? (
                    <img
                      src="/src/assets/images/feature_vision_scan_1796891194473.jpg"
                      alt="Everyday campus items scanned by computer vision"
                      referrerPolicy="no-referrer"
                      onError={() => setVisionImgError(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-slate-800">
                      <ScanEye className="w-10 h-10 text-cyan-400" />
                    </div>
                  )}
                </div>
                <div className="p-6 flex-1 flex flex-col justify-between">
                  <div>
                    <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-white mb-2">
                      Private Photo Analysis &amp; Redacted OCR
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      Upload multiple photos to private Supabase buckets. Agent 1 extracts colors, brands, and physical marks while automatically redacting personal ID numbers and documents.
                    </p>
                  </div>
                  <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-6 text-xs text-slate-500 dark:text-slate-400">
                    <span>MIME &amp; binary check</span>
                    <span>·</span>
                    <span>Signed URL isolation</span>
                    <span>·</span>
                    <span>Duplicate detection</span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 overflow-hidden flex flex-col">
                <div className="aspect-[4/3] bg-slate-900 overflow-hidden">
                  {!lockerImgError ? (
                    <img
                      src="/src/assets/images/feature_campus_locker_1796891195355.jpg"
                      alt="Campus smart recovery locker bank and check-in kiosk"
                      referrerPolicy="no-referrer"
                      onError={() => setLockerImgError(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-slate-800">
                      <QrCode className="w-10 h-10 text-blue-400" />
                    </div>
                  )}
                </div>
                <div className="p-6 flex-1 flex flex-col justify-between">
                  <div>
                    <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-white mb-2">
                      Blind Verification &amp; QR Pickup
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      Claimants answer AI-generated questions about non-public attributes. Verified pickups receive a 6-digit PIN and QR pass confirmed at the storage desk.
                    </p>
                  </div>
                  <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-4 text-xs text-slate-500 dark:text-slate-400">
                    <span>Escalation guardrails</span>
                    <span>·</span>
                    <span>Digital receipt log</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Five-Agent Autonomous Architecture */}
        <section id="agents" className="border-t border-slate-200 dark:border-slate-800/80 py-20 bg-white/60 dark:bg-slate-900/30">
          <div className="max-w-7xl mx-auto px-6">
            <div className="max-w-2xl mb-12">
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white mb-3">
                02. Five Specialized Autonomous Agents
              </h2>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Every task, timestamp, duration, and error is logged to PostgreSQL so campus staff can audit how each decision was reached.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
              {[
                {
                  num: '01',
                  name: 'Image Intelligence',
                  icon: ScanEye,
                  desc: 'Analyzes uploaded photos, detects category, color, brand, and redacts sensitive OCR text.',
                },
                {
                  num: '02',
                  name: 'Semantic Matching',
                  icon: Sparkles,
                  desc: 'Compares natural-language descriptions, ranks candidates, and explains match reasoning.',
                },
                {
                  num: '03',
                  name: 'Ownership Verification',
                  icon: ShieldCheck,
                  desc: 'Generates hidden-detail questions, scores responses, and flags suspicious claims.',
                },
                {
                  num: '04',
                  name: 'Location & Time',
                  icon: MapPin,
                  desc: 'Computes Haversine zone proximity, temporal compatibility, and optimal recovery hubs.',
                },
                {
                  num: '05',
                  name: 'Recovery Coordinator',
                  icon: Lock,
                  desc: 'Orchestrates agents, triggers real-time notifications, schedules QR handovers, and logs receipts.',
                },
              ].map((agent) => {
                const Icon = agent.icon;
                return (
                  <div
                    key={agent.num}
                    className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-4">
                        <span className="font-mono text-xs text-blue-600 dark:text-cyan-400">
                          Agent {agent.num}
                        </span>
                        <Icon className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      </div>
                      <h3 className="font-display font-semibold text-slate-900 dark:text-white mb-2">
                        {agent.name}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {agent.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Multi-Factor Matching Breakdown */}
        <section id="matching" className="border-t border-slate-200 dark:border-slate-800/80 py-20">
          <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6">
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white mb-4">
                03. Transparent Multi-Factor Scoring
              </h2>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
                Administrators can tune factor weights live in PostgreSQL. When an item lacks photos or brand metadata, FindIt AI normalizes active signals rather than penalizing incomplete reports.
              </p>
              <div className="space-y-4">
                {[
                  { label: 'Image Similarity', pct: 35 },
                  { label: 'Semantic Description', pct: 30 },
                  { label: 'Location Proximity', pct: 15 },
                  { label: 'Category Compatibility', pct: 10 },
                  { label: 'Time Compatibility', pct: 10 },
                ].map((factor) => (
                  <div key={factor.label}>
                    <div className="flex justify-between text-xs font-medium mb-1.5">
                      <span className="text-slate-700 dark:text-slate-300">{factor.label}</span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                        {factor.pct}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-blue-600 dark:bg-cyan-500 rounded-full"
                        style={{ width: `${factor.pct * 2.2}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Attributable Testimonial adjacent to proof */}
            <div className="lg:col-span-6 p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70">
              <p className="text-base text-slate-700 dark:text-slate-200 leading-relaxed mb-6">
                “Before consolidating intake, our security desk fielded dozens of duplicate emails across four campus buildings with no way to verify hidden item details remotely. Moving to structured reporting, blind verification questions, and QR handovers cut desk triage time dramatically while protecting high-value laptops and IDs.”
              </p>
              <div className="flex items-center gap-4 pt-5 border-t border-slate-200 dark:border-slate-800">
                <div className="w-12 h-12 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0">
                  {!avatarImgError ? (
                    <img
                      src="/src/assets/images/avatar_coordinator_1796891197115.jpg"
                      alt="Dr. Elena Vance, Director of Campus Operations"
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarImgError(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs font-semibold">
                      EV
                    </div>
                  )}
                </div>
                <div>
                  <p className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                    Dr. Elena Vance
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Director of Campus Operations · Pacific Ridge University
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ Section */}
        <section id="faq" className="border-t border-slate-200 dark:border-slate-800/80 py-20 bg-white/60 dark:bg-slate-900/30">
          <div className="max-w-4xl mx-auto px-6">
            <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white mb-8">
              Frequently Asked Questions
            </h2>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q} className="py-5">
                    <button
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="w-full flex items-center justify-between text-left gap-4"
                    >
                      <span className="font-display font-semibold text-slate-900 dark:text-white">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed pr-8">
                        {item.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* CTA Banner */}
        <section className="py-20">
          <div className="max-w-5xl mx-auto px-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-900 dark:bg-slate-900 text-white p-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
              <div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight mb-2">
                  Ready to report or recover an item?
                </h2>
                <p className="text-sm text-slate-300 max-w-xl">
                  Sign in with your campus account to submit reports, inspect AI matches in real time, and verify ownership securely.
                </p>
              </div>
              <button
                onClick={() => (user ? onNavigateApp() : onNavigateAuth('signup'))}
                className="px-6 py-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium text-sm transition-colors whitespace-nowrap shrink-0"
              >
                {user ? 'Launch Workspace' : 'Get Started Now'}
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 py-8">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span className="font-display font-semibold text-slate-900 dark:text-white">
              FindIt AI
            </span>
            <span>·</span>
            <span>Autonomous Lost &amp; Found Ecosystem</span>
          </div>
          <div className="flex items-center gap-6">
            <button
              onClick={onOpenSetupGuide}
              className="hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              Supabase &amp; Setup Diagnostics
            </button>
            <button
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {theme === 'dark' ? 'Light Theme' : 'Dark Theme'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
