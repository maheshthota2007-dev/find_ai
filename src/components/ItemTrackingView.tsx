import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, Circle, PackageCheck, QrCode } from 'lucide-react';
import type { FoundItem, LostItem } from '../types/domain';

interface ItemTrackingViewProps {
  lostItems: LostItem[];
  foundItems: FoundItem[];
  onGoToMatches: () => void;
}

const STAGES = [
  { key: 'submitted', label: 'Report Submitted' },
  { key: 'analyzing', label: 'AI Analysis Completed' },
  { key: 'matched', label: 'Potential Match Identified' },
  { key: 'verification_pending', label: 'Verification Pending' },
  { key: 'verified', label: 'Ownership Verified' },
  { key: 'recovery_scheduled', label: 'Recovery Scheduled' },
  { key: 'returned', label: 'Item Returned' },
];

function getStageIndex(status: string): number {
  const idx = STAGES.findIndex((s) => s.key === status);
  if (idx >= 0) return idx;
  if (status === 'unclaimed') return 1;
  if (status === 'closed') return 6;
  return 0;
}

export function ItemTrackingView({
  lostItems,
  foundItems,
  onGoToMatches,
}: ItemTrackingViewProps) {
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [openQrId, setOpenQrId] = useState<string | null>(null);

  const combined = [
    ...lostItems.map((l) => ({ ...l, kind: 'Lost' as const, itemType: 'lost' as const, loc: l.last_seen_location, when: l.lost_at })),
    ...foundItems.map((f) => ({ ...f, kind: 'Found' as const, itemType: 'found' as const, loc: f.found_location, when: f.found_at })),
  ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  useEffect(() => {
    let cancelled = false;
    async function buildQrs() {
      const next: Record<string, string> = {};
      for (const item of combined.slice(0, 20)) {
        // Strictly non-private QR payload (never includes private notes or expected facts)
        const payload = JSON.stringify({
          qrType: 'findit-report',
          itemType: item.itemType,
          itemId: item.id,
        });
        try {
          next[`${item.kind}-${item.id}`] = await QRCode.toDataURL(payload, { width: 140, margin: 1 });
        } catch {
          // ignore
        }
      }
      if (!cancelled) setQrMap(next);
    }
    buildQrs();
    return () => {
      cancelled = true;
    };
  }, [lostItems, foundItems]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Item Recovery Tracking &amp; Smart QR Passes
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            End-to-end milestone timeline from initial submission through QR-verified handover.
          </p>
        </div>
        <button
          onClick={onGoToMatches}
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap shrink-0"
        >
          Open Smart Matching
        </button>
      </div>

      {combined.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-12 text-center">
          <PackageCheck className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h3 className="font-display font-semibold text-slate-900 dark:text-white mb-1">
            No active reports to track
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Submit a lost or found report to follow its real-time AI pipeline milestones and generate a QR pass.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {combined.map((item) => {
            const activeIdx = getStageIndex(item.status);
            const key = `${item.kind}-${item.id}`;
            const qrUrl = qrMap[key];
            const showQr = openQrId === key;

            return (
              <div
                key={key}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-6 space-y-5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">
                      {item.kind} Report · {item.category} · {item.location_zone} ({item.loc})
                    </p>
                    <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                      {item.item_name}
                    </h3>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {new Date(item.when).toLocaleString()}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOpenQrId(showQr ? null : key)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <QrCode className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400" />
                      {showQr ? 'Hide QR Pass' : 'Report QR'}
                    </button>
                  </div>
                </div>

                {showQr && qrUrl && (
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-col sm:flex-row items-center gap-4">
                    <img
                      src={qrUrl}
                      alt={`QR pass for ${item.item_name}`}
                      className="w-28 h-28 rounded-lg border border-slate-200 dark:border-slate-700 bg-white p-1 shrink-0"
                    />
                    <div className="text-xs space-y-1.5">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        Smart Report QR Code (Non-Private Reference)
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">
                        Present this QR code at any campus security desk or recovery hub for instant lookup. Private verification notes are never encoded in QR payloads.
                      </p>
                      <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300 break-all">
                        {JSON.stringify({ qrType: 'findit-report', itemType: item.itemType, itemId: item.id })}
                      </p>
                    </div>
                  </div>
                )}

                {/* 7-Stage Pipeline Stepper */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 pt-2">
                  {STAGES.map((stage, idx) => {
                    const completed = idx <= activeIdx;
                    return (
                      <div
                        key={stage.key}
                        className={`p-3 rounded-lg border text-xs ${
                          completed
                            ? 'border-blue-600/40 dark:border-cyan-500/40 bg-blue-50/60 dark:bg-blue-950/20 text-slate-900 dark:text-white'
                            : 'border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 mb-1">
                          {completed ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400 shrink-0" />
                          ) : (
                            <Circle className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span className="font-mono text-[11px] tabular-nums">0{idx + 1}</span>
                        </div>
                        <p className="font-medium leading-snug">{stage.label}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
