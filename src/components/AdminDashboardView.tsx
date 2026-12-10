import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Check,
  Loader2,
  Package,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AIMatch, FoundItem, LostItem, Profile, RecoveryRequest } from '../types/domain';

interface AdminOverviewData {
  kpis: {
    totalUsers: number;
    totalLost: number;
    totalFound: number;
    successfulRecoveries: number;
    pendingRecoveries?: number;
    unclaimedItems: number;
    suspiciousOrEscalated: number;
    totalMatches: number;
  };
  users: Profile[];
  lostItems: LostItem[];
  foundItems: FoundItem[];
  matches?: AIMatch[];
  recoveryRequests?: RecoveryRequest[];
  verifications: Array<{
    id: string;
    match_id: string;
    claimant_id: string;
    answers: Record<string, string>;
    confidence_score: number;
    status: string;
    ai_assessment?: { reasoning?: string };
    created_at: string;
  }>;
  activities?: Array<{
    id: string;
    user_id?: string | null;
    entity_type: string;
    entity_id: string;
    action: string;
    created_at: string;
  }>;
  auditLogs: Array<{
    id: string;
    admin_id: string;
    action: string;
    target_table: string;
    reason?: string | null;
    created_at: string;
  }>;
  matchingConfig: {
    weight_image: number;
    weight_description: number;
    weight_category: number;
    weight_location: number;
    weight_time: number;
    min_match_threshold: number;
  };
}

export function AdminDashboardView() {
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingWeights, setSavingWeights] = useState(false);
  const [itemFilter, setItemFilter] = useState<'all' | 'lost' | 'found'>('all');
  const [weights, setWeights] = useState({
    weight_image: 0.35,
    weight_description: 0.3,
    weight_category: 0.1,
    weight_location: 0.15,
    weight_time: 0.1,
    min_match_threshold: 45,
  });
  const [notice, setNotice] = useState<string | null>(null);

  const loadAdmin = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<AdminOverviewData>('/admin/overview');
      setData(res);
      setWeights({
        weight_image: Number(res.matchingConfig.weight_image),
        weight_description: Number(res.matchingConfig.weight_description),
        weight_category: Number(res.matchingConfig.weight_category),
        weight_location: Number(res.matchingConfig.weight_location),
        weight_time: Number(res.matchingConfig.weight_time),
        min_match_threshold: Number(res.matchingConfig.min_match_threshold),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin console.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAdmin();
  }, [loadAdmin]);

  async function handleRoleChange(userId: string, role: string) {
    setNotice(null);
    try {
      await apiRequest(`/admin/users/${userId}/role`, {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      setNotice('User role updated and logged to admin audit trail.');
      await loadAdmin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role update failed.');
    }
  }

  async function handleItemStatusChange(itemType: 'lost' | 'found', itemId: string, status: string) {
    setNotice(null);
    try {
      await apiRequest(`/admin/items/${itemType}/${itemId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setNotice(`Updated ${itemType} item status to "${status}" and logged audit entry.`);
      await loadAdmin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Item status update failed.');
    }
  }

  async function handleVerificationDecision(responseId: string, decision: 'verified' | 'rejected') {
    setNotice(null);
    try {
      await apiRequest(`/admin/verifications/${responseId}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reason:
            decision === 'verified'
              ? 'Administrator approved escalated ownership claim.'
              : 'Administrator rejected inconsistent claim.',
        }),
      });
      setNotice(`Verification claim marked as ${decision}.`);
      await loadAdmin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Decision failed.');
    }
  }

  async function handleSaveWeights(e: React.FormEvent) {
    e.preventDefault();
    setSavingWeights(true);
    setNotice(null);
    try {
      await apiRequest('/admin/matching-config', {
        method: 'PUT',
        body: JSON.stringify(weights),
      });
      setNotice('Matching engine weights updated in PostgreSQL.');
      await loadAdmin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save weights.');
    } finally {
      setSavingWeights(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-56 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 p-6 text-sm text-red-700 dark:text-red-300 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold mb-1">Administrator Access Required</p>
          <p>{error}</p>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const categoryTotals: Record<string, { lost: number; found: number }> = {};
  for (const l of data.lostItems) {
    if (!categoryTotals[l.category]) categoryTotals[l.category] = { lost: 0, found: 0 };
    categoryTotals[l.category].lost += 1;
  }
  for (const f of data.foundItems) {
    if (!categoryTotals[f.category]) categoryTotals[f.category] = { lost: 0, found: 0 };
    categoryTotals[f.category].found += 1;
  }
  const categoryChart = Object.entries(categoryTotals)
    .map(([category, counts]) => ({ category, ...counts, total: counts.lost + counts.found }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 6);
  const maxCategory = Math.max(1, ...categoryChart.map((c) => c.total));

  const managedItems = [
    ...(itemFilter !== 'found'
      ? data.lostItems.map((l) => ({
          id: l.id,
          type: 'lost' as const,
          name: l.item_name,
          category: l.category,
          zone: l.location_zone,
          status: l.status,
          created_at: l.created_at,
        }))
      : []),
    ...(itemFilter !== 'lost'
      ? data.foundItems.map((f) => ({
          id: f.id,
          type: 'found' as const,
          name: f.item_name,
          category: f.category,
          zone: f.location_zone,
          status: f.status,
          created_at: f.created_at,
        }))
      : []),
  ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Administrator Operations Console
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Verified server-side governance over users, reports, pending recoveries, AI matching weights, and audit logs.
          </p>
        </div>
        <button
          onClick={loadAdmin}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Console
        </button>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-4">
        {[
          { label: 'Total Users', value: data.kpis.totalUsers },
          { label: 'Lost Reports', value: data.kpis.totalLost },
          { label: 'Found Reports', value: data.kpis.totalFound },
          { label: 'AI Matches', value: data.kpis.totalMatches },
          { label: 'Pending Recoveries', value: data.kpis.pendingRecoveries ?? (data.recoveryRequests || []).filter((r) => r.status !== 'completed').length },
          { label: 'Verified Recoveries', value: data.kpis.successfulRecoveries },
          { label: 'Escalated / Flagged', value: data.kpis.suspiciousOrEscalated },
        ].map((k) => (
          <div
            key={k.label}
            className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel"
          >
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">{k.label}</p>
            <p className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {k.value}
            </p>
          </div>
        ))}
      </div>

      {/* Real Database Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
              Category Volume Breakdown (Real DB Records)
            </h2>
          </div>
          {categoryChart.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">No lost or found reports recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {categoryChart.map((c) => (
                <div key={c.category} className="text-xs space-y-1">
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="text-slate-700 dark:text-slate-200">{c.category}</span>
                    <span className="text-slate-500">
                      {c.lost} lost · {c.found} found
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
                    <div
                      className="h-full bg-blue-600"
                      style={{ width: `${Math.round((c.lost / maxCategory) * 100)}%` }}
                    />
                    <div
                      className="h-full bg-cyan-500"
                      style={{ width: `${Math.round((c.found / maxCategory) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* AI Matching Overview */}
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
              AI Matching Overview
            </h2>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {(data.matches || []).length} recent match(es)
            </span>
          </div>
          {(data.matches || []).length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No AI matches recorded in PostgreSQL yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-56 overflow-y-auto">
              {(data.matches || []).slice(0, 12).map((m) => (
                <div key={m.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-white truncate">
                      {m.explanation}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {m.confidence_level} confidence · {m.status.replace(/_/g, ' ')}
                    </p>
                  </div>
                  <span className="font-mono text-sm font-bold text-blue-600 dark:text-cyan-400 tabular-nums shrink-0">
                    {m.overall_score}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Pending / Escalated Verification Queue */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Ownership Claims &amp; Suspicious Reports Review
          </h2>
          {data.verifications.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
              No ownership verification submissions pending review.
            </p>
          ) : (
            <div className="space-y-3 max-h-96 overflow-y-auto">
              {data.verifications.map((v) => (
                <div
                  key={v.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-2.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      Status: {v.status.replace(/_/g, ' ')}
                    </span>
                    <span className="font-mono tabular-nums text-blue-600 dark:text-cyan-400">
                      AI Score: {v.confidence_score}%
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {v.ai_assessment?.reasoning || 'Verification answers submitted.'}
                  </p>
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 p-2.5 rounded border border-slate-200 dark:border-slate-800 overflow-x-auto">
                    {JSON.stringify(v.answers)}
                  </div>
                  {(v.status === 'escalated' || v.status === 'flagged_suspicious' || v.status === 'pending') && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        onClick={() => handleVerificationDecision(v.id, 'verified')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve Release
                      </button>
                      <button
                        onClick={() => handleVerificationDecision(v.id, 'rejected')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium"
                      >
                        <X className="w-3.5 h-3.5" />
                        Reject Claim
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Configurable Matching Weights */}
        <form
          onSubmit={handleSaveWeights}
          className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Matching Engine Weights
            </h2>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            {[
              { key: 'weight_image', label: 'Image Weight (0–1)' },
              { key: 'weight_description', label: 'Description Weight' },
              { key: 'weight_location', label: 'Location Weight' },
              { key: 'weight_category', label: 'Category Weight' },
              { key: 'weight_time', label: 'Time Weight' },
              { key: 'min_match_threshold', label: 'Min Score Threshold (%)' },
            ].map((field) => (
              <div key={field.key}>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">
                  {field.label}
                </label>
                <input
                  type="number"
                  step={field.key === 'min_match_threshold' ? '1' : '0.05'}
                  min={0}
                  max={field.key === 'min_match_threshold' ? 100 : 1}
                  value={weights[field.key as keyof typeof weights]}
                  onChange={(e) =>
                    setWeights((prev) => ({
                      ...prev,
                      [field.key]: Number(e.target.value),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono tabular-nums"
                />
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={savingWeights}
            className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium flex items-center justify-center gap-2"
          >
            {savingWeights && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save Configurable Weights
          </button>
        </form>
      </div>

      {/* Item Management */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Package className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
            Item Management (Lost &amp; Found Records)
          </h2>
          <div className="flex items-center gap-1.5 text-xs">
            {(['all', 'lost', 'found'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setItemFilter(f)}
                className={`px-3 py-1 rounded-lg capitalize font-medium transition-colors ${
                  itemFilter === f
                    ? 'bg-blue-600 text-white'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Item</th>
                <th className="py-3 px-4">Zone</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {managedItems.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-6 px-4 text-center text-slate-500">
                    No items found.
                  </td>
                </tr>
              ) : (
                managedItems.slice(0, 30).map((item) => {
                  const statusOptions =
                    item.type === 'lost'
                      ? ['submitted', 'analyzing', 'matched', 'verification_pending', 'verified', 'recovery_scheduled', 'returned', 'closed']
                      : ['submitted', 'analyzing', 'matched', 'verification_pending', 'verified', 'recovery_scheduled', 'returned', 'unclaimed', 'closed'];
                  return (
                    <tr key={`${item.type}-${item.id}`}>
                      <td className="py-3 px-4 font-mono uppercase text-[11px] text-blue-600 dark:text-cyan-400">
                        {item.type}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900 dark:text-white">{item.name}</p>
                        <p className="text-slate-500">{item.category}</p>
                      </td>
                      <td className="py-3 px-4 text-slate-500">{item.zone}</td>
                      <td className="py-3 px-4">
                        <select
                          aria-label={`Change status for ${item.name}`}
                          value={item.status}
                          onChange={(e) => handleItemStatusChange(item.type, item.id, e.target.value)}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                        >
                          {statusOptions.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* User Management, Activity Logs & Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              User &amp; Role Management
            </h2>
          </div>
          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {data.users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900 dark:text-white">{u.full_name}</p>
                      <p className="text-slate-500">{u.email}</p>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={u.role}
                        onChange={(e) => handleRoleChange(u.id, e.target.value)}
                        className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                      >
                        <option value="student">student</option>
                        <option value="staff">staff</option>
                        <option value="admin">admin</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
              System Activity Logs
            </h2>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-80 overflow-y-auto">
            {(data.activities || []).length === 0 ? (
              <p className="p-6 text-xs text-slate-500">No system activity recorded yet.</p>
            ) : (
              (data.activities || []).map((act) => (
                <div key={act.id} className="p-4 text-xs space-y-1">
                  <div className="flex justify-between font-medium text-slate-900 dark:text-white">
                    <span>{act.action.replace(/_/g, ' ')}</span>
                    <span className="font-mono text-slate-500 tabular-nums">
                      {new Date(act.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="text-slate-500 dark:text-slate-400">
                    Entity: <code className="font-mono">{act.entity_type}</code>
                  </p>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800/90 glass-panel overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Admin Audit Logs
            </h2>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-80 overflow-y-auto">
            {data.auditLogs.length === 0 ? (
              <p className="p-6 text-xs text-slate-500">No administrative actions recorded yet.</p>
            ) : (
              data.auditLogs.map((log) => (
                <div key={log.id} className="p-4 text-xs space-y-1">
                  <div className="flex justify-between font-medium text-slate-900 dark:text-white">
                    <span>{log.action}</span>
                    <span className="font-mono text-slate-500 tabular-nums">
                      {new Date(log.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="text-slate-500 dark:text-slate-400">
                    Table: <code className="font-mono">{log.target_table}</code>
                    {log.reason ? ` · ${log.reason}` : ''}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
