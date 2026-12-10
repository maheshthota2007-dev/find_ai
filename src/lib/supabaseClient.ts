import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { RuntimeConfig } from '../types/domain';

let clientInstance: SupabaseClient | null = null;
let cachedConfig: RuntimeConfig | null = null;
let configInitPromise: Promise<RuntimeConfig> | null = null;
let clientInitPromise: Promise<SupabaseClient | null> | null = null;

let lastUsedKey = '';

export async function loadRuntimeConfig(forceRefresh = false): Promise<RuntimeConfig> {
  if (cachedConfig && !forceRefresh) return cachedConfig;
  if (configInitPromise && !forceRefresh) return configInitPromise;

  const envUrl = import.meta.env?.VITE_SUPABASE_URL as string | undefined;
  const envKey = import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

  const loader = (async (): Promise<RuntimeConfig> => {
    try {
      const res = await fetch('/api/config', { cache: 'no-store' });
      if (res.ok) {
        const serverCfg = (await res.json()) as RuntimeConfig;
        cachedConfig = {
          ...serverCfg,
          supabaseUrl: envUrl || serverCfg.supabaseUrl,
          supabasePublishableKey: envKey || serverCfg.supabasePublishableKey,
          supabaseConfigured: Boolean((envUrl || serverCfg.supabaseUrl) && (envKey || serverCfg.supabasePublishableKey)),
        };
        return cachedConfig;
      }
    } catch {
      // Fall back to Vite env vars
    }

    cachedConfig = {
      supabaseUrl: envUrl || 'https://agcuyzyrwagbxbsgxsqk.supabase.co',
      supabasePublishableKey: envKey || '',
      jwksUrl: 'https://agcuyzyrwagbxbsgxsqk.supabase.co/auth/v1/.well-known/jwks.json',
      supabaseConfigured: Boolean(envUrl && envKey),
      supabaseAdminConfigured: false,
      aiConfigured: false,
      storageBuckets: ['lost-item-images', 'found-item-images', 'profile-images'],
    };
    return cachedConfig;
  })();

  configInitPromise = loader;
  try {
    return await loader;
  } finally {
    if (configInitPromise === loader) {
      configInitPromise = null;
    }
  }
}

export async function getSupabaseClient(): Promise<SupabaseClient | null> {
  if (clientInstance && cachedConfig?.supabasePublishableKey === lastUsedKey && lastUsedKey) {
    return clientInstance;
  }
  if (clientInitPromise) {
    return clientInitPromise;
  }

  const init = (async (): Promise<SupabaseClient | null> => {
    const cfg = await loadRuntimeConfig();
    if (!cfg.supabaseUrl || !cfg.supabasePublishableKey) {
      return null;
    }
    if (clientInstance && lastUsedKey === cfg.supabasePublishableKey) {
      return clientInstance;
    }
    lastUsedKey = cfg.supabasePublishableKey;
    clientInstance = createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    });
    return clientInstance;
  })();

  clientInitPromise = init;
  try {
    return await init;
  } finally {
    if (clientInitPromise === init) {
      clientInitPromise = null;
    }
  }
}
