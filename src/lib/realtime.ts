import type { RealtimeChannel, RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { getSupabaseClient } from './supabaseClient';

export type RealtimeHealthState = 'UNCONFIGURED' | 'CHECKING' | 'CONNECTED' | 'ERROR';

/**
 * Safely tests Supabase Realtime WebSocket connectivity once without recursive
 * removeChannel -> onClose -> 'CLOSED' -> removeChannel stack overflows.
 */
export async function pingRealtimeHealth(
  timeoutMs = 3500,
  clientOverride?: Pick<Awaited<ReturnType<typeof getSupabaseClient>> & {}, 'channel' | 'removeChannel'> | null,
): Promise<RealtimeHealthState> {
  const supabase = clientOverride !== undefined ? clientOverride : await getSupabaseClient();
  if (!supabase) return 'UNCONFIGURED';

  return new Promise<RealtimeHealthState>((resolve) => {
    const channelName = `diagnostics-ping-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const channel = supabase.channel(channelName);
    let settled = false;
    let cleaned = false;

    const detachChannel = () => {
      if (cleaned) return;
      cleaned = true;
      // Schedule removal outside the synchronous Channel.trigger/onClose stack
      queueMicrotask(() => {
        void supabase.removeChannel(channel);
      });
    };

    const finish = (state: RealtimeHealthState) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      detachChannel();
      resolve(state);
    };

    const timer = setTimeout(() => {
      finish('ERROR');
    }, timeoutMs);

    channel.subscribe((status) => {
      if (settled) return;
      if (status === 'SUBSCRIBED') {
        finish('CONNECTED');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        finish('ERROR');
      } else if (status === 'CLOSED') {
        // Only treat CLOSED as an error if we haven't already settled/initiated teardown
        if (!cleaned) {
          finish('ERROR');
        }
      }
    });
  });
}

export interface PostgresChangeSubscriptionOptions {
  channelName: string;
  event?: '*' | 'INSERT' | 'UPDATE' | 'DELETE';
  schema?: string;
  table: string;
  filter?: string;
  debounceMs?: number;
  maxRetries?: number;
  onChange: (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => void;
  onStatusChange?: (status: string) => void;
}

/**
 * Manages a single non-duplicating Supabase Realtime channel subscription with:
 * - Strict unmount/dispose safety across async client initialization
 * - Debounced change callbacks to prevent React state update storms
 * - Bounded exponential backoff on transient socket errors (never infinite loops)
 * - Clean single-shot teardown avoiding recursive onClose loops
 */
export function subscribeToPostgresChanges(
  options: PostgresChangeSubscriptionOptions,
): () => void {
  let disposed = false;
  let activeChannel: RealtimeChannel | null = null;
  let retryCount = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  const maxRetries = options.maxRetries ?? 3;
  const debounceMs = options.debounceMs ?? 250;

  const cleanupChannel = async () => {
    const ch = activeChannel;
    activeChannel = null;
    if (!ch) return;
    const supabase = await getSupabaseClient().catch(() => null);
    if (supabase) {
      await supabase.removeChannel(ch).catch(() => {});
    }
  };

  const scheduleRetry = () => {
    if (disposed || retryCount >= maxRetries) return;
    retryCount += 1;
    const delayMs = Math.min(12000, 1000 * 2 ** (retryCount - 1));
    retryTimer = setTimeout(() => {
      if (!disposed) {
        void connect();
      }
    }, delayMs);
  };

  const connect = async () => {
    if (disposed) return;
    const supabase = await getSupabaseClient();
    if (!supabase || disposed) return;

    await cleanupChannel();
    if (disposed) return;

    // Remove any lingering client channel with the same topic to prevent duplicates
    const existing = supabase.getChannels().find((c) => c.topic === `realtime:${options.channelName}`);
    if (existing) {
      await supabase.removeChannel(existing).catch(() => {});
    }
    if (disposed) return;

    const channel = supabase.channel(options.channelName);
    activeChannel = channel;

    const pgFilter: {
      event: '*' | 'INSERT' | 'UPDATE' | 'DELETE';
      schema: string;
      table: string;
      filter?: string;
    } = {
      event: options.event ?? '*',
      schema: options.schema ?? 'public',
      table: options.table,
    };
    if (options.filter) {
      pgFilter.filter = options.filter;
    }

    channel
      .on('postgres_changes', pgFilter, (payload) => {
        if (disposed) return;
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          if (!disposed) {
            options.onChange(payload as RealtimePostgresChangesPayload<Record<string, unknown>>);
          }
        }, debounceMs);
      })
      .subscribe((status) => {
        if (disposed) return;
        options.onStatusChange?.(status);

        if (status === 'SUBSCRIBED') {
          retryCount = 0;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          if (activeChannel === channel) {
            activeChannel = null;
            queueMicrotask(() => {
              void supabase.removeChannel(channel).catch(() => {});
              scheduleRetry();
            });
          }
        }
      });
  };

  void connect();

  return () => {
    disposed = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (debounceTimer) clearTimeout(debounceTimer);
    void cleanupChannel();
  };
}
