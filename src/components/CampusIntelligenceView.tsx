import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Building2,
  Compass,
  ExternalLink,
  Loader2,
  MapPin,
  QrCode,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { RuntimeConfig } from '../types/domain';

interface ZoneHotspot {
  name: string;
  lat: number;
  lng: number;
  recoveryHub: string;
  xPct: number;
  yPct: number;
  lost: number;
  found: number;
  recovered: number;
  total: number;
  riskLevel: 'high' | 'elevated' | 'normal';
}

interface CampusAnalytics {
  categories: Array<{ category: string; lost: number; found: number }>;
  hotspots: ZoneHotspot[];
  totalRecovered: number;
  historicalSummary?: {
    totalLost: number;
    totalFound: number;
    unclaimedCount: number;
    recoveryRatePct: number;
    avgRecoveryHours: number | null;
  };
}

interface CampusIntelPrediction {
  topHotspot: string;
  topCategory: string;
  recommendations: string[];
}

interface RecoveryPredictionOutput {
  predictions: Array<{
    itemId: string;
    itemName: string;
    category: string;
    locationZone: string;
    estimatedLikelihoodPct: number;
    priority: 'high' | 'medium' | 'low';
    recommendedAction: string;
  }>;
}

export function CampusIntelligenceView() {
  const [data, setData] = useState<CampusAnalytics | null>(null);
  const [config, setConfig] = useState<RuntimeConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedZone, setSelectedZone] = useState<string>('Main Library');
  const [qrCodeUrl, setQrCodeUrl] = useState<string>('');

  // On-demand AI Predictions (Agents 7 & 10)
  const [runningIntel, setRunningIntel] = useState(false);
  const [campusIntel, setCampusIntel] = useState<CampusIntelPrediction | null>(null);
  const [recoveryPredictions, setRecoveryPredictions] = useState<RecoveryPredictionOutput | null>(null);

  useEffect(() => {
    setError(null);
    Promise.all([
      apiRequest<CampusAnalytics>('/analytics/campus'),
      fetch('/api/config').then((r) => r.json() as Promise<RuntimeConfig>),
    ])
      .then(([analyticsRes, cfg]) => {
        setData(analyticsRes);
        setConfig(cfg);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load campus analytics.');
      });
  }, []);

  useEffect(() => {
    const targetUrl = `${window.location.origin}/?zone=${encodeURIComponent(selectedZone)}`;
    QRCode.toDataURL(targetUrl, { width: 160, margin: 1 })
      .then(setQrCodeUrl)
      .catch(() => {});
  }, [selectedZone]);

  async function runPredictiveAgents() {
    setRunningIntel(true);
    setError(null);
    try {
      const [intelRes, predRes] = await Promise.all([
        apiRequest<{ result: CampusIntelPrediction }>('/agents/run-specialist', {
          method: 'POST',
          body: JSON.stringify({ agent: 'campus_intelligence' }),
        }),
        apiRequest<{ result: RecoveryPredictionOutput }>('/agents/run-specialist', {
          method: 'POST',
          body: JSON.stringify({ agent: 'recovery_prediction' }),
        }),
      ]);
      setCampusIntel(intelRes.result);
      setRecoveryPredictions(predRes.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run predictive campus intelligence.');
    } finally {
      setRunningIntel(false);
    }
  }

  const activeZoneObj = data?.hotspots.find((h) => h.name === selectedZone) || data?.hotspots[0];
  const externalMapHref = activeZoneObj
    ? `https://www.google.com/maps/search/?api=1&query=${activeZoneObj.lat},${activeZoneObj.lng}`
    : 'https://www.google.com/maps';

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Smart Campus Map &amp; Predictive Intelligence
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Building-level lost &amp; found pins, safe recovery desks, historical analytics, and on-demand Agent 7 &amp; 10 predictions.
          </p>
        </div>
        <button
          onClick={runPredictiveAgents}
          disabled={runningIntel}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {runningIntel ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          {runningIntel ? 'Running Agents 7 & 10...' : 'Generate AI Predictions'}
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Historical Analytics Strip (100% Real PostgreSQL Metrics) */}
      <div className="space-y-2">
        <p className="font-mono text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Historical Analytics (Verified PostgreSQL Records)
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
          {[
            { label: 'Total Lost', value: data?.historicalSummary?.totalLost ?? 0 },
            { label: 'Total Found', value: data?.historicalSummary?.totalFound ?? 0 },
            { label: 'Unclaimed Intake', value: data?.historicalSummary?.unclaimedCount ?? 0 },
            { label: 'Recovery Rate', value: `${data?.historicalSummary?.recoveryRatePct ?? 0}%` },
            {
              label: 'Avg Turnaround',
              value:
                data?.historicalSummary?.avgRecoveryHours !== null &&
                data?.historicalSummary?.avgRecoveryHours !== undefined
                  ? `${data.historicalSummary.avgRecoveryHours}h`
                  : '—',
            },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70"
            >
              <p className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</p>
              <p className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
                {kpi.value}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Interactive Campus Sector Map */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <MapPin className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
              Interactive Campus &amp; Venue Map
            </h2>
            <div className="flex items-center gap-3 text-[11px] text-slate-500">
              <span>{config?.googleMapsConfigured ? 'Maps API Ready' : 'Vector Grid Active'}</span>
              <a
                href={externalMapHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-blue-600 dark:text-cyan-400 hover:underline"
              >
                Open Coordinates <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          <div className="relative w-full h-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 overflow-hidden">
            <svg className="absolute inset-0 w-full h-full opacity-30" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <pattern id="campusGrid" width="32" height="32" patternUnits="userSpaceOnUse">
                  <path d="M 32 0 L 0 0 0 32" fill="none" stroke="currentColor" strokeWidth="0.5" className="text-slate-400 dark:text-slate-700" />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#campusGrid)" />
            </svg>

            {(data?.hotspots || []).map((zone) => {
              const isSelected = selectedZone === zone.name;
              const ringColor =
                zone.riskLevel === 'high'
                  ? 'bg-red-500/20 border-red-500 text-red-700 dark:text-red-300'
                  : zone.riskLevel === 'elevated'
                    ? 'bg-amber-500/20 border-amber-500 text-amber-800 dark:text-amber-300'
                    : 'bg-blue-500/15 border-blue-500 text-blue-700 dark:text-cyan-300';

              return (
                <button
                  key={zone.name}
                  onClick={() => setSelectedZone(zone.name)}
                  style={{ left: `${zone.xPct}%`, top: `${zone.yPct}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-transform ${ringColor} ${
                    isSelected ? 'scale-110 ring-2 ring-blue-500 z-10' : 'hover:scale-105'
                  }`}
                >
                  {zone.name} · {zone.lost}L/{zone.found}F/{zone.recovered}R
                </button>
              );
            })}
          </div>

          {activeZoneObj && (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="space-y-1">
                <p className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Compass className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400" />
                  {activeZoneObj.name} · Safe Recovery Hub: {activeZoneObj.recoveryHub}
                </p>
                <p className="text-slate-500 font-mono tabular-nums">
                  Coordinates: {activeZoneObj.lat.toFixed(4)}, {activeZoneObj.lng.toFixed(4)}
                </p>
              </div>
              <div className="flex items-center gap-4 font-mono tabular-nums">
                <span>Lost: <strong>{activeZoneObj.lost}</strong></span>
                <span>Found: <strong>{activeZoneObj.found}</strong></span>
                <span className="text-emerald-600 dark:text-emerald-400">
                  Recovered: <strong>{activeZoneObj.recovered}</strong>
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Zone QR Poster + Category Frequency Chart */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 flex items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                <QrCode className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
                Building Quick-Report QR
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Selected Zone: <strong className="text-slate-900 dark:text-white">{selectedZone}</strong>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Safe Recovery Point: {activeZoneObj?.recoveryHub || 'Student Union Security Desk'}
              </p>
            </div>
            {qrCodeUrl && (
              <img
                src={qrCodeUrl}
                alt={`QR code for ${selectedZone}`}
                className="w-24 h-24 rounded-lg border border-slate-200 dark:border-slate-700 bg-white p-1 shrink-0"
              />
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 space-y-4">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
              Category Volume Breakdown
            </h3>
            {!data || data.categories.length === 0 ? (
              <p className="text-xs text-slate-500">
                Submit reports to visualize category frequency patterns.
              </p>
            ) : (
              <div className="space-y-3">
                {data.categories.map((cat) => {
                  const total = cat.lost + cat.found;
                  return (
                    <div key={cat.category} className="text-xs">
                      <div className="flex justify-between mb-1">
                        <span className="text-slate-700 dark:text-slate-300">{cat.category}</span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {cat.lost} lost / {cat.found} found
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-blue-600 dark:bg-cyan-500 rounded-full"
                          style={{ width: `${Math.min(100, total * 15)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Clearly Separated AI Predictions & Preventive Recommendations */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-blue-600 dark:text-cyan-400">
              AI Predictions &amp; Preventive Intelligence (Agents 7 &amp; 10)
            </p>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Building2 className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
              Hotspot Prevention &amp; Open Case Recovery Forecasts
            </h2>
          </div>
        </div>

        {!campusIntel && !recoveryPredictions ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
            Click &ldquo;Generate AI Predictions&rdquo; above to execute Agent 7 (Campus Intelligence) and Agent 10 (Recovery Prediction) against your live PostgreSQL history.
          </p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {campusIntel && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Agent 7 · Preventive Recommendations
                  </span>
                  <span className="font-mono text-slate-500">
                    Focus: {campusIntel.topHotspot} ({campusIntel.topCategory})
                  </span>
                </div>
                <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300 list-disc pl-4">
                  {campusIntel.recommendations.map((rec, i) => (
                    <li key={i}>{rec}</li>
                  ))}
                </ul>
              </div>
            )}

            {recoveryPredictions && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 space-y-3">
                <span className="font-semibold text-xs text-slate-900 dark:text-white block">
                  Agent 10 · Open Case Recovery Likelihood
                </span>
                {recoveryPredictions.predictions.length === 0 ? (
                  <p className="text-xs text-slate-500">No open lost cases pending prediction.</p>
                ) : (
                  <div className="space-y-2">
                    {recoveryPredictions.predictions.slice(0, 4).map((p) => (
                      <div
                        key={p.itemId}
                        className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 dark:text-white truncate">
                            {p.itemName} · {p.locationZone}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">{p.recommendedAction}</p>
                        </div>
                        <span className="font-mono font-bold tabular-nums text-blue-600 dark:text-cyan-400 shrink-0">
                          {p.estimatedLikelihoodPct}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
