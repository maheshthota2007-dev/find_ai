import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Cpu,
  Languages,
  Loader2,
  MapPin,
  Play,
  RefreshCw,
  ScanEye,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { subscribeToPostgresChanges } from '../lib/realtime';
import type { AgentName, AgentTask } from '../types/domain';

interface AgentSummary {
  agent_name: AgentName;
  total: number;
  completed: number;
  fallback: number;
  failed: number;
  running: number;
  avgDurationMs: number;
  lastStatus: string;
  lastActivityAt: string | null;
  lastOutput: Record<string, unknown> | null;
  lastError: string | null;
}

const AGENT_META: Record<
  AgentName,
  {
    title: string;
    role: string;
    icon: React.ComponentType<{ className?: string }>;
    canTrigger?: boolean;
  }
> = {
  image_intelligence: {
    title: '01 · Image Intelligence',
    role: 'Multimodal vision, color/brand extraction, embedding vectors, redacted OCR',
    icon: ScanEye,
  },
  semantic_matching: {
    title: '02 · Semantic Matching',
    role: 'Natural-language description matching and configurable multi-factor ranking',
    icon: Sparkles,
  },
  ownership_verification: {
    title: '03 · Ownership Verification',
    role: 'Blind question synthesis, hidden-fact grading, escalation triage',
    icon: ShieldCheck,
  },
  location_time: {
    title: '04 · Location & Time',
    role: 'Haversine campus proximity, temporal window scoring, recovery hub routing',
    icon: MapPin,
  },
  recovery_coordinator: {
    title: '05 · Recovery Coordinator',
    role: 'Pipeline orchestration, real-time notifications, QR handover & receipt logging',
    icon: Cpu,
  },
  fraud_detection: {
    title: '06 · Fraud Detection',
    role: 'Suspicious claim screening, duplicate submission velocity, anomaly scoring',
    icon: ShieldAlert,
    canTrigger: true,
  },
  campus_intelligence: {
    title: '07 · Campus Intelligence',
    role: 'Hotspot analysis, high-loss zone prevention recommendations, staffing tips',
    icon: MapPin,
    canTrigger: true,
  },
  multilingual_assistant: {
    title: '08 · Multilingual Assistant',
    role: 'Voice transcription & structured intake across English, Telugu, Hindi, and more',
    icon: Languages,
  },
  analytics_intelligence: {
    title: '09 · Analytics Intelligence',
    role: 'Verified historical executive briefs and recovery turnaround synthesis',
    icon: BarChart3,
    canTrigger: true,
  },
  recovery_prediction: {
    title: '10 · Recovery Prediction',
    role: 'Open-case recovery likelihood estimation and next-best action prioritization',
    icon: TrendingUp,
    canTrigger: true,
  },
};

export function AgentMonitorView() {
  const [summary, setSummary] = useState<AgentSummary[]>([]);
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [triggering, setTriggering] = useState<AgentName | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadTelemetry = useCallback(async () => {
    setError(null);
    try {
      const res = await apiRequest<{ summary: AgentSummary[]; tasks: AgentTask[] }>(
        '/agents/telemetry',
      );
      setSummary(res.summary);
      setTasks(res.tasks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch agent telemetry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTelemetry();
  }, [loadTelemetry]);

  useEffect(() => {
    return subscribeToPostgresChanges({
      channelName: 'agent-tasks-live',
      event: '*',
      table: 'agent_tasks',
      onChange: () => {
        void loadTelemetry();
      },
    });
  }, [loadTelemetry]);

  async function triggerSpecialist(agent: AgentName) {
    setTriggering(agent);
    setError(null);
    setToast(null);
    try {
      await apiRequest('/agents/run-specialist', {
        method: 'POST',
        body: JSON.stringify({ agent }),
      });
      await loadTelemetry();
      setToast(`${AGENT_META[agent].title} completed live execution and logged to agent_tasks.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Specialist agent execution failed.');
    } finally {
      setTriggering(null);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-64 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => (
            <div key={i} className="h-44 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            AI Agent Command Center (10 Autonomous Agents)
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Live backend telemetry from PostgreSQL <code className="font-mono">agent_tasks</code> — reflecting actual executions, fallbacks, latencies, and failures.
          </p>
        </div>
        <button
          onClick={loadTelemetry}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Telemetry
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {toast && (
        <div className="p-4 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* 10-Agent Command Grid */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Core Pipeline (Agents 1–5) &amp; Specialist Intelligence Fleet (Agents 6–10)
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {tasks.length} recent task events
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 relative">
          {summary.map((agent, idx) => {
            const meta = AGENT_META[agent.agent_name];
            const Icon = meta.icon;
            const isRunning = agent.running > 0;
            const hasFailure = agent.failed > 0 && agent.lastStatus === 'failed';

            return (
              <motion.div
                key={agent.agent_name}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.03, duration: 0.25 }}
                className={`p-4 rounded-xl border flex flex-col justify-between ${
                  isRunning
                    ? 'border-blue-500 dark:border-cyan-400 bg-blue-50/40 dark:bg-blue-950/20'
                    : hasFailure
                      ? 'border-red-300 dark:border-red-800 bg-red-50/30 dark:bg-red-950/10'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <Icon className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0" />
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 uppercase">
                      {agent.lastStatus}
                    </span>
                  </div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
                    {meta.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mb-3">
                    {meta.role}
                  </p>
                </div>

                <div className="space-y-3">
                  {meta.canTrigger && (
                    <button
                      onClick={() => triggerSpecialist(agent.agent_name)}
                      disabled={triggering === agent.agent_name}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-300 dark:border-cyan-800 text-[11px] font-medium text-blue-700 dark:text-cyan-300 hover:bg-blue-50 dark:hover:bg-blue-950/30 disabled:opacity-50"
                    >
                      {triggering === agent.agent_name ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Play className="w-3 h-3" />
                      )}
                      {triggering === agent.agent_name ? 'Running...' : 'Run Agent Now'}
                    </button>
                  )}

                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <p className="text-slate-400">Done</p>
                      <p className="font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {agent.completed + agent.fallback}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Errors</p>
                      <p className="font-mono font-semibold tabular-nums text-red-600 dark:text-red-400">
                        {agent.failed}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Avg ms</p>
                      <p className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                        {agent.avgDurationMs}
                      </p>
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* Real Task Execution Log Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Audited Agent Task Ledger
          </h2>
          <Activity className="w-4 h-4 text-slate-400" />
        </div>

        {tasks.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No agent tasks executed yet. Submit a report or trigger a specialist agent above to observe live telemetry.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-3 px-4 font-medium">Agent</th>
                  <th className="py-3 px-4 font-medium">Task</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Duration</th>
                  <th className="py-3 px-4 font-medium">Timestamp</th>
                  <th className="py-3 px-4 font-medium">Notes / Output</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {tasks.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                      {t.agent_name}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">
                      {t.task_type}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          t.status === 'completed'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : t.status === 'fallback'
                              ? 'text-amber-600 dark:text-amber-400'
                              : t.status === 'failed'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-blue-600 dark:text-cyan-400'
                        }`}
                      >
                        {t.status === 'failed' ? (
                          <AlertCircle className="w-3.5 h-3.5" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        {t.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300">
                      {t.duration_ms ? `${t.duration_ms}ms` : '—'}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(t.created_at).toLocaleTimeString()}
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                      {t.error_message || JSON.stringify(t.output_summary || {})}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
