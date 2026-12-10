import express from 'express';
import multer from 'multer';
import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getSupabaseAdmin,
  getSupabaseJwksUrl,
  getSupabasePublishableKey,
  getSupabaseSecretKey,
  getSupabaseUrl,
  requireAdmin,
  requireAuth,
  type AuthenticatedRequest,
} from './supabase.ts';
import {
  evaluateOwnershipAnswers,
  generateHandoverCodes,
  generateVerificationQuestions,
  isGeminiConfigured,
  orchestrateReportWorkflow,
  runAnalyticsIntelligenceAgent,
  runCampusIntelligenceAgent,
  runFraudDetectionAgent,
  runMultilingualVoiceAgent,
  runRecoveryPredictionAgent,
  runVisualSearch2,
  verifyGeminiConnection,
} from './geminiAgents.ts';
import { CAMPUS_ZONES, ITEM_CATEGORIES, type MatchingStageEvent } from '../types/domain.ts';

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 5 },
});

// Simple sliding-window rate limiter per IP + route bucket
const rateBuckets = new Map<string, number[]>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const key = `${req.ip || 'unknown'}:${req.baseUrl}:${req.path}`;
    const now = Date.now();
    const recent = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    recent.push(now);
    rateBuckets.set(key, recent);
    next();
  };
}

function validateImageMagicBytes(buf: Buffer, mimeType: string): boolean {
  if (buf.length < 12) return false;
  if (mimeType === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buf.slice(0, 4).toString('ascii') === 'RIFF' &&
      buf.slice(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

async function attachSignedUrls(
  admin: SupabaseClient,
  images: Array<Record<string, unknown>>,
): Promise<Array<Record<string, unknown>>> {
  return Promise.all(
    images.map(async (img) => {
      const bucket = String(img.storage_bucket || '');
      const storagePath = String(img.storage_path || '');
      if (!bucket || !storagePath) return { ...img, signed_url: null };
      const { data } = await admin.storage.from(bucket).createSignedUrl(storagePath, 3600);
      return { ...img, signed_url: data?.signedUrl || null };
    }),
  );
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // Public runtime configuration (never includes secret keys)
  router.get('/config', (_req, res) => {
    const supabaseUrl = getSupabaseUrl();
    const supabasePublishableKey = getSupabasePublishableKey();
    res.json({
      supabaseUrl,
      supabasePublishableKey,
      jwksUrl: getSupabaseJwksUrl(),
      supabaseConfigured: Boolean(supabaseUrl && supabasePublishableKey),
      supabaseAdminConfigured: Boolean(getSupabaseAdmin()),
      aiConfigured: isGeminiConfigured(),
      googleMapsConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY),
      storageBuckets: ['lost-item-images', 'found-item-images', 'profile-images'],
    });
  });

  // Multi-Organization Directory (FindIt AI 2030)
  router.get('/organizations', requireAuth, async (_req: AuthenticatedRequest, res) => {
    const fallbackOrgs = [
      { id: 'main-campus', name: 'Pacific Ridge University', sector_type: 'university', city: 'Stanford Corridor', is_active: true },
      { id: 'skyport-intl', name: 'SkyPort International Airport', sector_type: 'airport', city: 'Terminal 1-3 Operations', is_active: true },
      { id: 'metro-central', name: 'Central Rail & Transit Hub', sector_type: 'railway', city: 'Downtown Concourse', is_active: true },
      { id: 'civic-medical', name: 'Civic Medical & Conference Center', sector_type: 'hospital', city: 'Medical District', is_active: true },
    ];
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.json({ organizations: fallbackOrgs, fromDatabase: false });
      return;
    }
    const { data, error } = await admin
      .from('organizations')
      .select('id, name, sector_type, city, is_active')
      .eq('is_active', true)
      .order('name', { ascending: true });
    if (error || !data || data.length === 0) {
      res.json({ organizations: fallbackOrgs, fromDatabase: false });
      return;
    }
    res.json({ organizations: data, fromDatabase: true });
  });

  // Honest independent diagnostics endpoint
  router.get('/health', async (_req, res) => {
    const supabaseUrl = getSupabaseUrl();
    const supabasePublishableKey = getSupabasePublishableKey();
    const supabaseSecretKey = getSupabaseSecretKey();
    const supabaseJwksUrl = getSupabaseJwksUrl();

    const missingEnvVars: string[] = [];
    if (!supabasePublishableKey) missingEnvVars.push('VITE_SUPABASE_PUBLISHABLE_KEY / SUPABASE_PUBLISHABLE_KEY');
    if (!supabaseSecretKey) missingEnvVars.push('SUPABASE_SECRET_KEY');
    if (!isGeminiConfigured()) missingEnvVars.push('GEMINI_API_KEY');

    const supabaseUrlConfigured = Boolean(supabaseUrl);
    const supabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);
    const admin = getSupabaseAdmin();
    const supabaseAdminConfigured = Boolean(admin);

    // 0. Verify live Gemini API key & model availability (never returns fake success)
    const geminiHealth = await verifyGeminiConnection();

    // 1. Verify Supabase Auth availability and OAuth provider settings independently
    const baseSupabaseUrl = supabaseUrl.replace(/\/$/, '');
    const oauthCallbackUrl = `${baseSupabaseUrl}/auth/v1/callback`;
    let authReachable = false;
    let authError: string | null = null;
    let googleOAuthEnabled = false;
    let googleOAuthError: string | null = null;

    try {
      const headers: Record<string, string> = {};
      if (supabasePublishableKey) {
        headers.apikey = supabasePublishableKey;
      }
      const [authRes, settingsRes] = await Promise.all([
        fetch(`${baseSupabaseUrl}/auth/v1/health`, {
          headers,
          signal: AbortSignal.timeout(4000),
        }),
        supabasePublishableKey
          ? fetch(`${baseSupabaseUrl}/auth/v1/settings`, {
              headers,
              signal: AbortSignal.timeout(4000),
            }).catch(() => null)
          : Promise.resolve(null),
      ]);

      if (authRes.ok) {
        authReachable = true;
      } else {
        // Fallback: check JWKS endpoint reachability
        const jwksRes = await fetch(supabaseJwksUrl, { signal: AbortSignal.timeout(4000) });
        if (jwksRes.ok) {
          authReachable = true;
        } else {
          authError = `Auth endpoint returned HTTP ${authRes.status}`;
        }
      }

      if (settingsRes && settingsRes.ok) {
        const settingsData = (await settingsRes.json().catch(() => null)) as {
          external?: Record<string, boolean>;
        } | null;
        googleOAuthEnabled = Boolean(settingsData?.external?.google);
        if (!googleOAuthEnabled) {
          googleOAuthError = 'Unsupported provider: Google OAuth is disabled in Supabase Auth Providers';
        }
      } else if (!supabasePublishableKey) {
        googleOAuthError = 'Publishable key required to inspect Supabase Auth provider settings';
      } else {
        googleOAuthError = settingsRes
          ? `Auth settings returned HTTP ${settingsRes.status}`
          : 'Unable to query Supabase Auth provider settings';
      }
    } catch (err) {
      authError = err instanceof Error ? err.message : 'Unable to reach Supabase Auth';
      googleOAuthError = authError;
    }

    // 2. Verify PostgreSQL connectivity, schema availability, table permissions, and matching_config access
    let postgresConnected = false;
    let databaseError: string | null = null;
    const missingTables: string[] = [];
    const permissionDeniedTables: string[] = [];
    const tableErrors: Record<string, string> = {};
    let otherDbError: string | null = null;

    const requiredTables = [
      'profiles',
      'lost_items',
      'found_items',
      'item_images',
      'ai_matches',
      'verification_questions',
      'verification_responses',
      'notifications',
      'recovery_requests',
      'recovery_records',
      'agent_tasks',
      'activity_logs',
      'admin_audit_logs',
      'matching_config',
    ];

    if (admin) {
      for (const tbl of requiredTables) {
        const { error, status: httpStatus } = await admin.from(tbl).select('id').limit(1);
        if (!error) {
          postgresConnected = true;
        } else if (
          httpStatus === 404 ||
          error.message?.toLowerCase().includes('does not exist') ||
          error.message?.toLowerCase().includes('could not find the table') ||
          error.code === '42P01' ||
          error.code === 'PGRST205'
        ) {
          postgresConnected = true;
          missingTables.push(tbl);
        } else {
          const msg = error.message || error.details || error.hint || `HTTP ${httpStatus || 'unknown'}`;
          const formatted = `${error.code || 'DB_ERROR'}: ${msg}`;
          if (error.code === '42501') {
            postgresConnected = true;
            permissionDeniedTables.push(tbl);
          } else {
            if (httpStatus && httpStatus < 500) {
              postgresConnected = true;
            }
            otherDbError = formatted;
          }
          tableErrors[tbl] = formatted;
          databaseError = formatted;
        }
      }
    }

    const schemaReady = postgresConnected && missingTables.length === 0;
    const tablePermissionsReady =
      schemaReady && permissionDeniedTables.length === 0 && !otherDbError;
    const matchingConfigError = tableErrors.matching_config || null;
    const matchingConfigAccessible = schemaReady && !matchingConfigError;

    // 3. Verify RLS policies independently
    let rlsReady = false;
    let rlsError: string | null = null;
    const missingPolicies: string[] = [];

    if (admin && schemaReady) {
      const { data: rlsRows, error: rpcErr } = await admin.rpc('get_rls_status');
      if (!rpcErr && Array.isArray(rlsRows) && rlsRows.length > 0) {
        for (const row of rlsRows as Array<{ table_name: string; rls_enabled: boolean; policy_count: number }>) {
          if (!row.rls_enabled || Number(row.policy_count) === 0) {
            missingPolicies.push(row.table_name);
          }
        }
        rlsReady = missingPolicies.length === 0;
      } else {
        if (rpcErr) {
          rlsError = `${rpcErr.code || 'RPC_ERROR'}: ${rpcErr.message}`;
        }
        // Fallback probe: test if anon key is blocked from reading private profiles table
        if (supabasePublishableKey) {
          try {
            const probeRes = await fetch(
              `${baseSupabaseUrl}/rest/v1/profiles?select=id&limit=1`,
              {
                headers: {
                  apikey: supabasePublishableKey,
                  Authorization: `Bearer ${supabasePublishableKey}`,
                },
                signal: AbortSignal.timeout(4000),
              },
            );
            if (probeRes.ok) {
              const rows = await probeRes.json();
              // Anon should see 0 rows or 401/403 under strict RLS
              rlsReady = Array.isArray(rows) && rows.length === 0;
              if (!rlsReady) missingPolicies.push('profiles');
            } else if (probeRes.status === 401 || probeRes.status === 403) {
              // Blocked for anon, though RPC get_rls_status is still needed to inspect per-table authenticated policies
              rlsReady = false;
            }
          } catch {
            rlsReady = false;
          }
        }
        if (!rlsReady && missingPolicies.length === 0) {
          missingPolicies.push('Run 002_rls_policies.sql & 005_repair_permissions_and_rls.sql');
        }
      }
    }

    // 4. Verify private storage buckets
    let storageBucketsReady = false;
    const missingBuckets: string[] = [];
    let storageError: string | null = null;
    const requiredBuckets = ['lost-item-images', 'found-item-images', 'profile-images'];

    if (admin) {
      const { data: buckets, error: bucketErr } = await admin.storage.listBuckets();
      if (bucketErr) {
        storageError = bucketErr.message;
      } else if (buckets) {
        const byId = new Map(buckets.map((b) => [b.id, b]));
        for (const bucketName of requiredBuckets) {
          const b = byId.get(bucketName);
          if (!b) {
            missingBuckets.push(bucketName);
          } else if (b.public) {
            missingBuckets.push(`${bucketName} (must be private)`);
          }
        }
        storageBucketsReady = missingBuckets.length === 0;
      }
    }

    // Determine exact status label
    let status:
      | 'CONNECTED'
      | 'MISSING CONFIGURATION'
      | 'MISSING TABLES'
      | 'PERMISSION DENIED'
      | 'MISSING POLICIES'
      | 'STORAGE NOT CONFIGURED'
      | 'API ERROR' = 'CONNECTED';

    if (!supabaseConfigured || !supabaseAdminConfigured) {
      status = 'MISSING CONFIGURATION';
    } else if (!postgresConnected || otherDbError) {
      status = 'API ERROR';
    } else if (!schemaReady) {
      status = 'MISSING TABLES';
    } else if (!tablePermissionsReady) {
      status = 'PERMISSION DENIED';
    } else if (!rlsReady) {
      status = 'MISSING POLICIES';
    } else if (!storageBucketsReady) {
      status = 'STORAGE NOT CONFIGURED';
    }

    const ok = status === 'CONNECTED';

    res.json({
      ok,
      status,
      supabaseUrlConfigured,
      supabaseConfigured,
      supabaseAdminConfigured,
      authReachable,
      authError,
      googleOAuthEnabled,
      googleOAuthError,
      oauthCallbackUrl,
      postgresConnected,
      databaseReachable: postgresConnected,
      databaseError,
      tableErrors,
      tablePermissionsReady,
      permissionDeniedTables,
      matchingConfigAccessible,
      matchingConfigError,
      schemaReady,
      missingTables,
      rlsReady,
      rlsError,
      missingPolicies,
      storageBucketsReady,
      missingBuckets,
      storageError,
      aiConfigured: geminiHealth.configured,
      aiVerified: geminiHealth.verified,
      aiStatus: geminiHealth.status,
      aiModel: geminiHealth.model,
      aiError: geminiHealth.error,
      missingEnvVars,
      checkedAt: new Date().toISOString(),
    });
  });

  // Public aggregate metrics for landing page (reads real DB counts if configured, zero fake counts)
  router.get('/public/metrics', async (_req, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.json({
        configured: false,
        totalReports: 0,
        recoveredCount: 0,
        activeMatches: 0,
        agentTasksCompleted: 0,
      });
      return;
    }

    const [lostCount, foundCount, recoveredCount, matchCount, agentCount] = await Promise.all([
      admin.from('lost_items').select('*', { count: 'exact', head: true }),
      admin.from('found_items').select('*', { count: 'exact', head: true }),
      admin.from('recovery_records').select('*', { count: 'exact', head: true }),
      admin.from('ai_matches').select('*', { count: 'exact', head: true }),
      admin.from('agent_tasks').select('*', { count: 'exact', head: true }).in('status', ['completed', 'fallback']),
    ]);

    const metricErr =
      lostCount.error ||
      foundCount.error ||
      recoveredCount.error ||
      matchCount.error ||
      agentCount.error;

    if (metricErr) {
      res.json({
        configured: false,
        error: metricErr.message || metricErr.code || 'Database permissions or tables pending',
        totalReports: 0,
        recoveredCount: 0,
        activeMatches: 0,
        agentTasksCompleted: 0,
      });
      return;
    }

    res.json({
      configured: true,
      totalReports: (lostCount.count || 0) + (foundCount.count || 0),
      recoveredCount: recoveredCount.count || 0,
      activeMatches: matchCount.count || 0,
      agentTasksCompleted: agentCount.count || 0,
    });
  });

  // Authenticated User Profile
  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }
    const { data, error } = await admin
      .from('profiles')
      .select('*')
      .eq('id', req.authUser!.id)
      .single();
    if (error) {
      res.status(404).json({ error: error.message });
      return;
    }
    res.json({ profile: data });
  });

  router.patch('/me', requireAuth, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }
    const { full_name, department, campus_zone, phone, contact_preference } = req.body || {};
    const updates: Record<string, unknown> = {};
    if (typeof full_name === 'string' && full_name.trim().length >= 2) {
      updates.full_name = full_name.trim().slice(0, 100);
    }
    if (typeof department === 'string') updates.department = department.trim().slice(0, 80);
    if (typeof campus_zone === 'string') updates.campus_zone = campus_zone.trim().slice(0, 80);
    if (typeof phone === 'string') updates.phone = phone.trim().slice(0, 30);
    if (['in_app', 'email', 'phone'].includes(contact_preference)) {
      updates.contact_preference = contact_preference;
    }

    const { data, error } = await admin
      .from('profiles')
      .update(updates)
      .eq('id', req.authUser!.id)
      .select('*')
      .single();
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ profile: data });
  });

  // Secure Image Upload to Private Supabase Storage Bucket
  router.post(
    '/storage/upload',
    rateLimit(30, 60_000),
    requireAuth,
    upload.array('files', 4),
    async (req: AuthenticatedRequest, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: 'Supabase storage requires server configuration.' });
        return;
      }

      const itemType = req.body.itemType;
      if (!['lost', 'found', 'profile'].includes(itemType)) {
        res.status(400).json({ error: 'Invalid itemType. Must be lost, found, or profile.' });
        return;
      }

      const bucket =
        itemType === 'lost'
          ? 'lost-item-images'
          : itemType === 'found'
            ? 'found-item-images'
            : 'profile-images';

      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'No image files uploaded.' });
        return;
      }

      const uploadedImages: Array<Record<string, unknown>> = [];

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (!ALLOWED_MIME.has(file.mimetype)) {
          res.status(400).json({ error: `Unsupported MIME type: ${file.mimetype}. Only JPEG, PNG, and WebP are allowed.` });
          return;
        }
        if (file.size > MAX_UPLOAD_BYTES) {
          res.status(400).json({ error: `File ${file.originalname} exceeds 5MB limit.` });
          return;
        }
        if (!validateImageMagicBytes(file.buffer, file.mimetype)) {
          res.status(400).json({ error: `File ${file.originalname} failed binary signature validation.` });
          return;
        }

        const ext = file.mimetype === 'image/png' ? 'png' : file.mimetype === 'image/webp' ? 'webp' : 'jpg';
        const uniquePath = `${req.authUser!.id}/${Date.now()}-${crypto.randomUUID()}.${ext}`;

        const { error: uploadErr } = await admin.storage
          .from(bucket)
          .upload(uniquePath, file.buffer, {
            contentType: file.mimetype,
            upsert: false,
          });

        if (uploadErr) {
          res.status(500).json({ error: `Storage upload failed: ${uploadErr.message}` });
          return;
        }

        const { data: imgRow, error: dbErr } = await admin
          .from('item_images')
          .insert({
            item_type: itemType,
            uploader_id: req.authUser!.id,
            storage_bucket: bucket,
            storage_path: uniquePath,
            mime_type: file.mimetype,
            size_bytes: file.size,
            is_primary: i === 0,
          })
          .select('*')
          .single();

        if (dbErr || !imgRow) {
          await admin.storage.from(bucket).remove([uniquePath]);
          res.status(500).json({ error: dbErr?.message || 'Failed to save image metadata.' });
          return;
        }

        const { data: signed } = await admin.storage
          .from(bucket)
          .createSignedUrl(uniquePath, 3600);

        uploadedImages.push({ ...imgRow, signed_url: signed?.signedUrl || null });
      }

      res.status(201).json({ images: uploadedImages });
    },
  );

  // Authorized Private Image Signed URL Endpoint
  router.get('/storage/signed-url', requireAuth, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase storage requires server configuration.' });
      return;
    }

    const bucket = String(req.query.bucket || '');
    const storagePath = String(req.query.path || '');
    if (!['lost-item-images', 'found-item-images', 'profile-images'].includes(bucket) || !storagePath) {
      res.status(400).json({ error: 'Valid bucket and storage path are required.' });
      return;
    }

    const { data: img, error: imgErr } = await admin
      .from('item_images')
      .select('id, uploader_id, lost_item_id, found_item_id')
      .eq('storage_bucket', bucket)
      .eq('storage_path', storagePath)
      .maybeSingle();

    if (imgErr || !img) {
      res.status(404).json({ error: 'Image record not found.' });
      return;
    }

    let authorized = img.uploader_id === req.authUser!.id || req.authUser!.role === 'admin';
    if (!authorized && (img.lost_item_id || img.found_item_id)) {
      const col = img.lost_item_id ? 'lost_item_id' : 'found_item_id';
      const val = img.lost_item_id || img.found_item_id;
      const { data: matchRows } = await admin
        .from('ai_matches')
        .select('lost_item_id, found_item_id')
        .eq(col, val);

      if (matchRows && matchRows.length > 0) {
        const lostIds = matchRows.map((m) => m.lost_item_id);
        const foundIds = matchRows.map((m) => m.found_item_id);
        const [{ data: lMatch }, { data: fMatch }] = await Promise.all([
          admin.from('lost_items').select('id').in('id', lostIds).eq('user_id', req.authUser!.id).limit(1),
          admin.from('found_items').select('id').in('id', foundIds).eq('user_id', req.authUser!.id).limit(1),
        ]);
        authorized = Boolean((lMatch && lMatch.length > 0) || (fMatch && fMatch.length > 0));
      }
    }

    if (!authorized) {
      res.status(403).json({ error: 'Unauthorized to access this private image.' });
      return;
    }

    const { data: signed, error: signErr } = await admin.storage
      .from(bucket)
      .createSignedUrl(storagePath, 3600);
    if (signErr || !signed) {
      res.status(500).json({ error: signErr?.message || 'Failed to generate signed URL.' });
      return;
    }

    res.json({ signedUrl: signed.signedUrl });
  });

  // Dashboard Overview (strictly scoped to authenticated user)
  router.get('/dashboard', requireAuth, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }

    const uid = req.authUser!.id;

    const [lostRes, foundRes, notifRes, activityRes, recoveryReqRes, recoveryRecRes] =
      await Promise.all([
        admin.from('lost_items').select('*').eq('user_id', uid).order('created_at', { ascending: false }),
        admin.from('found_items').select('*').eq('user_id', uid).order('created_at', { ascending: false }),
        admin.from('notifications').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(30),
        admin.from('activity_logs').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(20),
        admin
          .from('recovery_requests')
          .select('*')
          .or(`claimant_id.eq.${uid},finder_id.eq.${uid}`)
          .order('created_at', { ascending: false }),
        admin
          .from('recovery_records')
          .select('*')
          .or(`owner_id.eq.${uid},handed_over_by.eq.${uid}`)
          .order('returned_at', { ascending: false }),
      ]);

    const firstError =
      lostRes.error ||
      foundRes.error ||
      notifRes.error ||
      activityRes.error ||
      recoveryReqRes.error ||
      recoveryRecRes.error;
    if (firstError) {
      res.status(500).json({ error: `Database query failed: ${firstError.message}` });
      return;
    }

    const lostItems = lostRes.data || [];
    const foundItems = foundRes.data || [];
    const lostIds = lostItems.map((l) => l.id);
    const foundIds = foundItems.map((f) => f.id);

    // Fetch matches belonging to user's lost or found items
    let matches: Array<Record<string, unknown>> = [];
    if (lostIds.length > 0 || foundIds.length > 0) {
      const filters: string[] = [];
      if (lostIds.length > 0) filters.push(`lost_item_id.in.(${lostIds.join(',')})`);
      if (foundIds.length > 0) filters.push(`found_item_id.in.(${foundIds.join(',')})`);
      const { data: mData } = await admin
        .from('ai_matches')
        .select('*')
        .or(filters.join(','))
        .order('overall_score', { ascending: false });
      matches = mData || [];
    }

    // Attach images to user's items
    const allItemIds = [...lostIds, ...foundIds];
    let imagesByItem: Record<string, Array<Record<string, unknown>>> = {};
    if (allItemIds.length > 0) {
      const { data: imgs } = await admin
        .from('item_images')
        .select('*')
        .eq('uploader_id', uid);
      const signedImgs = await attachSignedUrls(admin, imgs || []);
      for (const img of signedImgs) {
        const key = String(img.lost_item_id || img.found_item_id || '');
        if (key) {
          if (!imagesByItem[key]) imagesByItem[key] = [];
          imagesByItem[key].push(img);
        }
      }
    }

    const enrichedLost = lostItems.map((l) => ({ ...l, images: imagesByItem[l.id] || [] }));
    const enrichedFound = foundItems.map((f) => ({ ...f, images: imagesByItem[f.id] || [] }));

    const pendingVerification = matches.filter(
      (m) => m.status === 'verification_requested' || m.status === 'escalated',
    ).length;

    const recoverySuccessRatePct =
      lostItems.length > 0
        ? Math.min(100, Math.round(((recoveryRecRes.data || []).length / lostItems.length) * 100))
        : 0;

    // Weekly reporting trends (last 7 days from actual DB timestamps)
    const now = new Date();
    const weeklyTrends = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(now);
      d.setDate(now.getDate() - (6 - i));
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-US', { weekday: 'short' });
      const lostCount = lostItems.filter((l) => String(l.created_at || '').startsWith(key)).length;
      const foundCount = foundItems.filter((f) => String(f.created_at || '').startsWith(key)).length;
      return { date: key, label, lost: lostCount, found: foundCount };
    });

    // Monthly recovery trends (last 6 months from actual DB timestamps)
    const recoveryRecs = recoveryRecRes.data || [];
    const monthlyTrends = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-US', { month: 'short' });
      const reported =
        lostItems.filter((l) => String(l.created_at || '').startsWith(ym)).length +
        foundItems.filter((f) => String(f.created_at || '').startsWith(ym)).length;
      const recovered = recoveryRecs.filter((r) => String(r.returned_at || '').startsWith(ym)).length;
      return { month: ym, label, reported, recovered };
    });

    // Category distribution & location hotspots from user records
    const categoryMap: Record<string, { lost: number; found: number }> = {};
    const zoneMap: Record<string, number> = {};
    for (const l of lostItems) {
      if (!categoryMap[l.category]) categoryMap[l.category] = { lost: 0, found: 0 };
      categoryMap[l.category].lost += 1;
      zoneMap[l.location_zone] = (zoneMap[l.location_zone] || 0) + 1;
    }
    for (const f of foundItems) {
      if (!categoryMap[f.category]) categoryMap[f.category] = { lost: 0, found: 0 };
      categoryMap[f.category].found += 1;
      zoneMap[f.location_zone] = (zoneMap[f.location_zone] || 0) + 1;
    }

    res.json({
      stats: {
        totalLost: lostItems.length,
        totalFound: foundItems.length,
        potentialMatches: matches.length,
        recoveredItems: recoveryRecs.length,
        pendingVerification,
        recoverySuccessRatePct,
      },
      charts: {
        weeklyTrends,
        monthlyTrends,
        categoryDistribution: Object.entries(categoryMap)
          .map(([category, counts]) => ({ category, ...counts }))
          .sort((a, b) => b.lost + b.found - (a.lost + a.found))
          .slice(0, 6),
        locationHotspots: Object.entries(zoneMap)
          .map(([zone, total]) => ({ zone, total }))
          .sort((a, b) => b.total - a.total)
          .slice(0, 5),
      },
      lostItems: enrichedLost,
      foundItems: enrichedFound,
      matches,
      notifications: notifRes.data || [],
      activities: activityRes.data || [],
      recoveryRequests: recoveryReqRes.data || [],
      recoveryRecords: recoveryRecs,
    });
  });

  // Report Lost Item + Trigger 5-Agent Workflow
  router.post(
    '/reports/lost',
    rateLimit(20, 60_000),
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: 'Supabase server credentials are not configured.' });
        return;
      }

      const {
        item_name,
        category,
        description,
        brand,
        color,
        identifying_features,
        private_verification_notes,
        last_seen_location,
        location_zone,
        lost_at,
        contact_preference,
        image_ids,
        is_high_value,
      } = req.body || {};

      if (!item_name || String(item_name).trim().length < 2) {
        res.status(400).json({ error: 'Item name is required (at least 2 characters).' });
        return;
      }
      if (!ITEM_CATEGORIES.includes(category)) {
        res.status(400).json({ error: 'Invalid item category.' });
        return;
      }
      if (!description || String(description).trim().length < 10) {
        res.status(400).json({ error: 'Description must be at least 10 characters.' });
        return;
      }
      if (!last_seen_location || !lost_at) {
        res.status(400).json({ error: 'Last seen location and approximate date/time are required.' });
        return;
      }

      const parsedLostAt = new Date(lost_at);
      if (Number.isNaN(parsedLostAt.getTime())) {
        res.status(400).json({ error: 'Invalid date/time format for lost_at.' });
        return;
      }

      const zoneObj = CAMPUS_ZONES.find((z) => z.name === location_zone) || CAMPUS_ZONES[4];

      const { data: inserted, error } = await admin
        .from('lost_items')
        .insert({
          user_id: req.authUser!.id,
          item_name: String(item_name).trim().slice(0, 140),
          category,
          description: String(description).trim(),
          brand: brand ? String(brand).trim().slice(0, 80) : null,
          color: color ? String(color).trim().slice(0, 50) : null,
          identifying_features: identifying_features ? String(identifying_features).trim() : null,
          private_verification_notes: private_verification_notes
            ? String(private_verification_notes).trim()
            : null,
          last_seen_location: String(last_seen_location).trim(),
          location_zone: zoneObj.name,
          latitude: zoneObj.lat,
          longitude: zoneObj.lng,
          lost_at: parsedLostAt.toISOString(),
          contact_preference: ['in_app', 'email', 'phone'].includes(contact_preference)
            ? contact_preference
            : 'in_app',
          is_high_value: Boolean(is_high_value) || category === 'Electronics' || category === 'Documents & IDs',
          status: 'submitted',
        })
        .select('*')
        .single();

      if (error || !inserted) {
        res.status(400).json({ error: error?.message || 'Failed to save lost item report.' });
        return;
      }

      // Link uploaded image_ids owned by this user
      if (Array.isArray(image_ids) && image_ids.length > 0) {
        await admin
          .from('item_images')
          .update({ lost_item_id: inserted.id })
          .in('id', image_ids)
          .eq('uploader_id', req.authUser!.id);
      }

      await admin.from('activity_logs').insert({
        user_id: req.authUser!.id,
        entity_type: 'lost_item',
        entity_id: inserted.id,
        action: 'report_submitted',
        details: { item_name: inserted.item_name, category: inserted.category },
      });

      // Execute 5-Agent autonomous pipeline (supports SSE real-time progress when ?stream=1)
      const isStream = req.query.stream === '1';
      if (isStream) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();
      }

      const orchestration = await orchestrateReportWorkflow(admin, {
        triggerType: 'lost',
        itemId: inserted.id,
        userId: req.authUser!.id,
        onProgress: isStream
          ? (stageEvent: MatchingStageEvent) => {
              res.write(`data: ${JSON.stringify({ type: 'stage', ...stageEvent })}\n\n`);
            }
          : undefined,
      });

      const { data: updated } = await admin
        .from('lost_items')
        .select('*')
        .eq('id', inserted.id)
        .single();

      if (isStream) {
        res.write(
          `data: ${JSON.stringify({
            type: 'complete',
            item: updated || inserted,
            matchesCreated: orchestration.matchesCreated,
          })}\n\n`,
        );
        res.end();
        return;
      }

      res.status(201).json({
        item: updated || inserted,
        matchesCreated: orchestration.matchesCreated,
      });
    },
  );

  // Report Found Item + Trigger 5-Agent Workflow
  router.post(
    '/reports/found',
    rateLimit(20, 60_000),
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: 'Supabase server credentials are not configured.' });
        return;
      }

      const {
        item_name,
        category,
        description,
        brand,
        color,
        visible_condition,
        safe_storage_location,
        found_location,
        location_zone,
        found_at,
        contact_preference,
        private_notes,
        image_ids,
        is_high_value,
      } = req.body || {};

      if (!item_name || String(item_name).trim().length < 2) {
        res.status(400).json({ error: 'Item name is required.' });
        return;
      }
      if (!ITEM_CATEGORIES.includes(category)) {
        res.status(400).json({ error: 'Invalid item category.' });
        return;
      }
      if (!description || String(description).trim().length < 10) {
        res.status(400).json({ error: 'Description must be at least 10 characters.' });
        return;
      }
      if (!found_location || !safe_storage_location || !found_at) {
        res.status(400).json({
          error: 'Found location, safe storage location, and found date/time are required.',
        });
        return;
      }

      const parsedFoundAt = new Date(found_at);
      if (Number.isNaN(parsedFoundAt.getTime())) {
        res.status(400).json({ error: 'Invalid date/time format for found_at.' });
        return;
      }

      const zoneObj = CAMPUS_ZONES.find((z) => z.name === location_zone) || CAMPUS_ZONES[4];

      const { data: inserted, error } = await admin
        .from('found_items')
        .insert({
          user_id: req.authUser!.id,
          item_name: String(item_name).trim().slice(0, 140),
          category,
          description: String(description).trim(),
          brand: brand ? String(brand).trim().slice(0, 80) : null,
          color: color ? String(color).trim().slice(0, 50) : null,
          visible_condition: visible_condition ? String(visible_condition).trim() : 'Good',
          safe_storage_location: String(safe_storage_location).trim(),
          found_location: String(found_location).trim(),
          location_zone: zoneObj.name,
          latitude: zoneObj.lat,
          longitude: zoneObj.lng,
          found_at: parsedFoundAt.toISOString(),
          contact_preference: ['in_app', 'email', 'phone'].includes(contact_preference)
            ? contact_preference
            : 'in_app',
          private_notes: private_notes ? String(private_notes).trim() : null,
          is_high_value: Boolean(is_high_value) || category === 'Electronics' || category === 'Documents & IDs',
          status: 'submitted',
        })
        .select('*')
        .single();

      if (error || !inserted) {
        res.status(400).json({ error: error?.message || 'Failed to save found item submission.' });
        return;
      }

      if (Array.isArray(image_ids) && image_ids.length > 0) {
        await admin
          .from('item_images')
          .update({ found_item_id: inserted.id })
          .in('id', image_ids)
          .eq('uploader_id', req.authUser!.id);
      }

      await admin.from('activity_logs').insert({
        user_id: req.authUser!.id,
        entity_type: 'found_item',
        entity_id: inserted.id,
        action: 'found_submitted',
        details: { item_name: inserted.item_name, category: inserted.category },
      });

      const isStream = req.query.stream === '1';
      if (isStream) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();
      }

      const orchestration = await orchestrateReportWorkflow(admin, {
        triggerType: 'found',
        itemId: inserted.id,
        userId: req.authUser!.id,
        onProgress: isStream
          ? (stageEvent: MatchingStageEvent) => {
              res.write(`data: ${JSON.stringify({ type: 'stage', ...stageEvent })}\n\n`);
            }
          : undefined,
      });

      const { data: updated } = await admin
        .from('found_items')
        .select('*')
        .eq('id', inserted.id)
        .single();

      if (isStream) {
        res.write(
          `data: ${JSON.stringify({
            type: 'complete',
            item: updated || inserted,
            matchesCreated: orchestration.matchesCreated,
          })}\n\n`,
        );
        res.end();
        return;
      }

      res.status(201).json({
        item: updated || inserted,
        matchesCreated: orchestration.matchesCreated,
      });
    },
  );

  // Authorized Smart Matches (sanitized: never exposes private_notes or expected_facts)
  router.get('/matches', requireAuth, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }

    const uid = req.authUser!.id;
    const isAdmin = req.authUser!.role === 'admin';

    let query = admin.from('ai_matches').select('*').order('overall_score', { ascending: false });

    if (!isAdmin) {
      const [{ data: myLost }, { data: myFound }] = await Promise.all([
        admin.from('lost_items').select('id').eq('user_id', uid),
        admin.from('found_items').select('id').eq('user_id', uid),
      ]);
      const lostIds = (myLost || []).map((l) => l.id);
      const foundIds = (myFound || []).map((f) => f.id);

      if (lostIds.length === 0 && foundIds.length === 0) {
        res.json({ matches: [] });
        return;
      }
      const filters: string[] = [];
      if (lostIds.length > 0) filters.push(`lost_item_id.in.(${lostIds.join(',')})`);
      if (foundIds.length > 0) filters.push(`found_item_id.in.(${foundIds.join(',')})`);
      query = query.or(filters.join(','));
    }

    const { data: matchRows, error } = await query.limit(50);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    const enriched = await Promise.all(
      (matchRows || []).map(async (m) => {
        const [{ data: lost }, { data: found }, { data: lostImgs }, { data: foundImgs }, { data: vq }, { data: vr }, { data: rr }] =
          await Promise.all([
            admin
              .from('lost_items')
              .select('id, user_id, item_name, category, description, brand, color, last_seen_location, location_zone, lost_at, status, is_high_value, ai_analysis')
              .eq('id', m.lost_item_id)
              .single(),
            admin
              .from('found_items')
              .select('id, user_id, item_name, category, description, brand, color, visible_condition, safe_storage_location, found_location, location_zone, found_at, status, is_high_value, ai_analysis')
              .eq('id', m.found_item_id)
              .single(),
            admin.from('item_images').select('*').eq('lost_item_id', m.lost_item_id),
            admin.from('item_images').select('*').eq('found_item_id', m.found_item_id),
            admin.from('verification_questions').select('id, questions').eq('match_id', m.id).maybeSingle(),
            admin
              .from('verification_responses')
              .select('id, confidence_score, status, ai_assessment, created_at')
              .eq('match_id', m.id)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle(),
            admin.from('recovery_requests').select('*').eq('match_id', m.id).maybeSingle(),
          ]);

        const signedLostImgs = await attachSignedUrls(admin, lostImgs || []);
        const signedFoundImgs = await attachSignedUrls(admin, foundImgs || []);

        return {
          ...m,
          lost_item: lost ? { ...lost, images: signedLostImgs } : null,
          found_item: found ? { ...found, images: signedFoundImgs } : null,
          verification_question: vq || null,
          verification_response: vr || null,
          recovery_request: rr || null,
        };
      }),
    );

    res.json({ matches: enriched });
  });

  // Re-run matching manually for an item owned by user
  router.post('/matches/run', rateLimit(10, 60_000), requireAuth, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }

    const { itemType, itemId } = req.body || {};
    if (!['lost', 'found'].includes(itemType) || !itemId) {
      res.status(400).json({ error: 'itemType (lost|found) and itemId are required.' });
      return;
    }

    const table = itemType === 'lost' ? 'lost_items' : 'found_items';
    const { data: item } = await admin.from(table).select('id, user_id').eq('id', itemId).single();
    if (!item) {
      res.status(404).json({ error: 'Item not found.' });
      return;
    }
    if (item.user_id !== req.authUser!.id && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'Unauthorized to run matching for this item.' });
      return;
    }

    const result = await orchestrateReportWorkflow(admin, {
      triggerType: itemType,
      itemId,
      userId: item.user_id,
    });

    res.json(result);
  });

  // Request Ownership Verification (Agent 3 generates questions without leaking answers)
  router.post(
    '/matches/:matchId/request-verification',
    rateLimit(15, 60_000),
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: 'Supabase server credentials are not configured.' });
        return;
      }

      const { matchId } = req.params;
      const { data: match } = await admin.from('ai_matches').select('*').eq('id', matchId).single();
      if (!match) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }

      const [{ data: lostItem }, { data: foundItem }] = await Promise.all([
        admin.from('lost_items').select('*').eq('id', match.lost_item_id).single(),
        admin.from('found_items').select('*').eq('id', match.found_item_id).single(),
      ]);

      if (!lostItem || !foundItem) {
        res.status(404).json({ error: 'Linked items not found.' });
        return;
      }

      if (lostItem.user_id !== req.authUser!.id && req.authUser!.role !== 'admin') {
        res.status(403).json({ error: 'Only the lost-item owner can request ownership verification.' });
        return;
      }

      const generated = await generateVerificationQuestions(admin, {
        matchId: match.id,
        lostItem,
        foundItem,
      });

      await Promise.all([
        admin.from('ai_matches').update({ status: 'verification_requested' }).eq('id', match.id),
        admin.from('lost_items').update({ status: 'verification_pending' }).eq('id', lostItem.id),
        admin.from('found_items').update({ status: 'verification_pending' }).eq('id', foundItem.id),
        admin.from('notifications').insert({
          user_id: foundItem.user_id,
          title: 'New ownership verification request',
          message: `The potential owner of "${foundItem.item_name}" has initiated verification.`,
          type: 'verification_request',
          related_match_id: match.id,
          related_item_id: foundItem.id,
        }),
      ]);

      res.json({
        questionId: generated.questionRecordId,
        questions: generated.questions,
      });
    },
  );

  // Submit Ownership Verification Answers
  router.post(
    '/verifications/:questionId/submit',
    rateLimit(10, 60_000),
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: 'Supabase server credentials are not configured.' });
        return;
      }

      const { questionId } = req.params;
      const { answers } = req.body || {};

      if (!answers || typeof answers !== 'object') {
        res.status(400).json({ error: 'Verification answers object is required.' });
        return;
      }

      const { data: qRow } = await admin
        .from('verification_questions')
        .select('*')
        .eq('id', questionId)
        .single();

      if (!qRow) {
        res.status(404).json({ error: 'Verification challenge not found.' });
        return;
      }

      const [{ data: lostItem }, { data: foundItem }] = await Promise.all([
        admin.from('lost_items').select('id, user_id, item_name, is_high_value').eq('id', qRow.lost_item_id).single(),
        admin.from('found_items').select('id, user_id, item_name, safe_storage_location, is_high_value').eq('id', qRow.found_item_id).single(),
      ]);

      if (!lostItem || !foundItem) {
        res.status(404).json({ error: 'Linked items missing.' });
        return;
      }

      if (lostItem.user_id !== req.authUser!.id && req.authUser!.role !== 'admin') {
        res.status(403).json({ error: 'Only the lost-item owner may submit verification answers.' });
        return;
      }

      const assessment = await evaluateOwnershipAnswers(admin, {
        matchId: qRow.match_id,
        questionId: qRow.id,
        questions: qRow.questions as Array<{ id: string; question: string }>,
        expectedFacts: (qRow.expected_facts as Record<string, unknown>) || {},
        answers: answers as Record<string, string>,
        isHighValue: Boolean(lostItem.is_high_value || foundItem.is_high_value),
      });

      // Agent 6: Screen submission for fraud or duplicate velocity patterns
      const fraudRisk = await runFraudDetectionAgent(admin, {
        claimantId: req.authUser!.id,
        matchId: qRow.match_id,
        answers: answers as Record<string, string>,
        confidenceScore: assessment.confidenceScore,
      });

      const effectiveStatus =
        fraudRisk.riskLevel === 'high' ? 'flagged_suspicious' : assessment.status;

      const { data: respRow, error: insertErr } = await admin
        .from('verification_responses')
        .insert({
          question_id: qRow.id,
          match_id: qRow.match_id,
          claimant_id: req.authUser!.id,
          answers,
          ai_assessment: {
            reasoning: assessment.reasoning,
            requiresHumanApproval: assessment.requiresHumanApproval || fraudRisk.riskLevel === 'high',
            fraudRisk,
          },
          confidence_score: assessment.confidenceScore,
          status: effectiveStatus,
        })
        .select('*')
        .single();

      if (insertErr || !respRow) {
        res.status(400).json({ error: insertErr?.message || 'Failed to save verification response.' });
        return;
      }

      let recoveryRequest = null;

      if (effectiveStatus === 'verified') {
        const codes = generateHandoverCodes();
        const { data: rr } = await admin
          .from('recovery_requests')
          .insert({
            match_id: qRow.match_id,
            claimant_id: req.authUser!.id,
            finder_id: foundItem.user_id,
            verification_response_id: respRow.id,
            pickup_location: foundItem.safe_storage_location || 'Student Union Security Desk',
            handover_code: codes.handoverCode,
            qr_token: codes.qrToken,
            status: 'awaiting_schedule',
          })
          .select('*')
          .single();
        recoveryRequest = rr;

        await Promise.all([
          admin.from('ai_matches').update({ status: 'verified' }).eq('id', qRow.match_id),
          admin.from('lost_items').update({ status: 'verified' }).eq('id', lostItem.id),
          admin.from('found_items').update({ status: 'verified' }).eq('id', foundItem.id),
          admin.from('notifications').insert({
            user_id: req.authUser!.id,
            title: 'Ownership verified',
            message: `Your ownership claim for "${lostItem.item_name}" passed verification (${assessment.confidenceScore}%). Schedule pickup to receive your QR handover pass.`,
            type: 'verification_result',
            related_match_id: qRow.match_id,
            related_item_id: lostItem.id,
          }),
        ]);
      } else {
        await Promise.all([
          admin.from('ai_matches').update({ status: 'escalated' }).eq('id', qRow.match_id),
          admin.from('notifications').insert({
            user_id: req.authUser!.id,
            title:
              effectiveStatus === 'flagged_suspicious'
                ? 'Verification flagged for review'
                : 'Claim escalated to campus staff',
            message:
              'Because this item is high-value or needs additional confirmation, an administrator will review your responses before releasing the item.',
            type: 'verification_result',
            related_match_id: qRow.match_id,
            related_item_id: lostItem.id,
          }),
        ]);

        // Notify admins
        const { data: admins } = await admin.from('profiles').select('id').eq('role', 'admin');
        if (admins && admins.length > 0) {
          await admin.from('notifications').insert(
            admins.map((a) => ({
              user_id: a.id,
              title: `Verification ${effectiveStatus} (${assessment.confidenceScore}%)`,
              message: `Claim for "${lostItem.item_name}" requires administrator decision.`,
              type: 'admin_update',
              related_match_id: qRow.match_id,
              related_item_id: lostItem.id,
            })),
          );
        }
      }

      res.json({
        response: respRow,
        assessment: { ...assessment, status: effectiveStatus },
        fraudRisk,
        recoveryRequest,
      });
    },
  );

  // Schedule Recovery Handover
  router.post('/recovery/:requestId/schedule', requireAuth, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }

    const { requestId } = req.params;
    const { pickup_location, scheduled_at } = req.body || {};

    const { data: rr } = await admin
      .from('recovery_requests')
      .select('*')
      .eq('id', requestId)
      .single();

    if (!rr) {
      res.status(404).json({ error: 'Recovery request not found.' });
      return;
    }

    if (
      rr.claimant_id !== req.authUser!.id &&
      rr.finder_id !== req.authUser!.id &&
      req.authUser!.role !== 'admin'
    ) {
      res.status(403).json({ error: 'Unauthorized to schedule this recovery.' });
      return;
    }

    let scheduledIso = new Date(Date.now() + 86400000).toISOString();
    if (scheduled_at) {
      const parsedScheduled = new Date(scheduled_at);
      if (Number.isNaN(parsedScheduled.getTime())) {
        res.status(400).json({ error: 'Invalid date/time format for scheduled_at.' });
        return;
      }
      scheduledIso = parsedScheduled.toISOString();
    }

    const { data: updated, error } = await admin
      .from('recovery_requests')
      .update({
        pickup_location: pickup_location || rr.pickup_location,
        scheduled_at: scheduledIso,
        status: 'scheduled',
      })
      .eq('id', requestId)
      .select('*')
      .single();

    if (error || !updated) {
      res.status(400).json({ error: error?.message || 'Could not schedule recovery.' });
      return;
    }

    const { data: match } = await admin.from('ai_matches').select('*').eq('id', rr.match_id).single();
    if (match) {
      await Promise.all([
        admin.from('lost_items').update({ status: 'recovery_scheduled' }).eq('id', match.lost_item_id),
        admin.from('found_items').update({ status: 'recovery_scheduled' }).eq('id', match.found_item_id),
      ]);
    }

    await admin.from('notifications').insert([
      {
        user_id: rr.claimant_id,
        title: 'Recovery appointment scheduled',
        message: `Pickup scheduled at ${updated.pickup_location}. Present QR code or handover PIN ${updated.handover_code}.`,
        type: 'recovery_appointment',
        related_match_id: rr.match_id,
      },
      {
        user_id: rr.finder_id,
        title: 'Recovery handover scheduled',
        message: `Handover appointment set at ${updated.pickup_location}.`,
        type: 'recovery_appointment',
        related_match_id: rr.match_id,
      },
    ]);

    res.json({ recoveryRequest: updated });
  });

  // Complete Recovery via Handover Code / QR Verification
  router.post('/recovery/:requestId/complete', requireAuth, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }

    const { requestId } = req.params;
    const { handover_code, notes } = req.body || {};

    const { data: rr } = await admin.from('recovery_requests').select('*').eq('id', requestId).single();
    if (!rr) {
      res.status(404).json({ error: 'Recovery request not found.' });
      return;
    }

    const isParticipantOrAdmin =
      rr.finder_id === req.authUser!.id ||
      rr.claimant_id === req.authUser!.id ||
      req.authUser!.role === 'admin' ||
      req.authUser!.role === 'staff';

    if (!isParticipantOrAdmin) {
      res.status(403).json({ error: 'Unauthorized to complete this recovery.' });
      return;
    }

    if (String(handover_code || '').trim() !== rr.handover_code) {
      res.status(400).json({ error: 'Invalid 6-digit handover confirmation code.' });
      return;
    }

    const { data: match } = await admin.from('ai_matches').select('*').eq('id', rr.match_id).single();
    if (!match) {
      res.status(404).json({ error: 'Associated match not found.' });
      return;
    }

    const receiptCode = `REC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const { data: record, error } = await admin
      .from('recovery_records')
      .insert({
        recovery_request_id: rr.id,
        match_id: match.id,
        lost_item_id: match.lost_item_id,
        found_item_id: match.found_item_id,
        owner_id: rr.claimant_id,
        handed_over_by: req.authUser!.id,
        pickup_location: rr.pickup_location,
        handover_method: 'qr_in_person',
        receipt_code: receiptCode,
        notes: notes ? String(notes).trim() : null,
      })
      .select('*')
      .single();

    if (error || !record) {
      res.status(400).json({ error: error?.message || 'Failed to record recovery.' });
      return;
    }

    await Promise.all([
      admin.from('recovery_requests').update({ status: 'completed' }).eq('id', rr.id),
      admin.from('ai_matches').update({ status: 'recovered' }).eq('id', match.id),
      admin.from('lost_items').update({ status: 'returned' }).eq('id', match.lost_item_id),
      admin.from('found_items').update({ status: 'returned' }).eq('id', match.found_item_id),
      admin.from('notifications').insert([
        {
          user_id: rr.claimant_id,
          title: 'Item returned successfully',
          message: `Recovery complete. Digital receipt ${receiptCode} issued for your returned item.`,
          type: 'item_returned',
          related_match_id: match.id,
        },
        {
          user_id: rr.finder_id,
          title: 'Found item returned to owner',
          message: `Thank you! Handover completed with digital receipt ${receiptCode}.`,
          type: 'item_returned',
          related_match_id: match.id,
        },
      ]),
      admin.from('activity_logs').insert({
        user_id: req.authUser!.id,
        entity_type: 'recovery_record',
        entity_id: record.id,
        action: 'item_returned',
        details: { receipt_code: receiptCode, pickup_location: rr.pickup_location },
      }),
    ]);

    res.json({ record });
  });

  // Smart QR Verification & Staff Scanner Endpoint (never leaks private notes)
  router.post('/recovery/verify-qr', rateLimit(20, 60_000), requireAuth, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }

    const { qr_payload } = req.body || {};
    if (!qr_payload) {
      res.status(400).json({ error: 'QR token or scanned JSON payload is required.' });
      return;
    }

    let token = String(qr_payload).trim();
    let reportLookup: { itemType?: string; itemId?: string } | null = null;
    try {
      const parsed = JSON.parse(token);
      if (parsed.token) token = String(parsed.token);
      else if (parsed.qrType === 'findit-report') reportLookup = parsed;
    } catch {
      // raw token string
    }

    if (reportLookup?.itemId && ['lost', 'found'].includes(String(reportLookup.itemType))) {
      const tbl = reportLookup.itemType === 'lost' ? 'lost_items' : 'found_items';
      const { data: item } = await admin
        .from(tbl)
        .select('id, user_id, item_name, category, location_zone, status, created_at')
        .eq('id', reportLookup.itemId)
        .maybeSingle();
      if (!item) {
        res.status(404).json({ error: 'Report QR reference not found.' });
        return;
      }
      if (item.user_id !== req.authUser!.id && !['admin', 'staff'].includes(req.authUser!.role)) {
        res.status(403).json({ error: 'Staff, admin, or report owner privileges required to inspect report QR.' });
        return;
      }
      res.json({
        verifiedType: 'report',
        item: {
          id: item.id,
          type: reportLookup.itemType,
          item_name: item.item_name,
          category: item.category,
          location_zone: item.location_zone,
          status: item.status,
          created_at: item.created_at,
        },
      });
      return;
    }

    const { data: rr } = await admin
      .from('recovery_requests')
      .select('id, match_id, claimant_id, finder_id, pickup_location, scheduled_at, status, handover_code')
      .eq('qr_token', token)
      .maybeSingle();

    if (!rr) {
      res.status(404).json({ error: 'No recovery request matches this QR handover token.' });
      return;
    }

    const authorized =
      rr.claimant_id === req.authUser!.id ||
      rr.finder_id === req.authUser!.id ||
      ['admin', 'staff'].includes(req.authUser!.role);

    if (!authorized) {
      res.status(403).json({ error: 'Unauthorized to verify this handover QR.' });
      return;
    }

    res.json({ verifiedType: 'handover', recoveryRequest: rr });
  });

  // AI Visual Search 2.0 (Photo and/or Natural Language + Embedding-2)
  router.post(
    '/search/visual',
    rateLimit(25, 60_000),
    requireAuth,
    upload.single('file'),
    async (req: AuthenticatedRequest, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: 'Supabase server credentials are not configured.' });
        return;
      }

      const queryText = String(req.body?.query || '').trim();
      const categoryFilter = req.body?.category ? String(req.body.category) : 'All';
      const file = req.file;

      if (!queryText && !file) {
        res.status(400).json({ error: 'Provide a search description or upload a query photo.' });
        return;
      }

      if (file) {
        if (!ALLOWED_MIME.has(file.mimetype)) {
          res.status(400).json({ error: 'Unsupported photo format. Use JPEG, PNG, or WebP.' });
          return;
        }
        if (!validateImageMagicBytes(file.buffer, file.mimetype)) {
          res.status(400).json({ error: 'Uploaded file failed binary image verification.' });
          return;
        }
      }

      const result = await runVisualSearch2(admin, {
        userId: req.authUser!.id,
        userRole: req.authUser!.role,
        queryText,
        categoryFilter,
        imageBuffer: file?.buffer,
        imageMimeType: file?.mimetype,
      });

      res.json(result);
    },
  );

  // AI Voice & Multilingual Report Parsing (English, Telugu, Hindi, Auto)
  router.post(
    '/voice/parse',
    rateLimit(20, 60_000),
    requireAuth,
    upload.single('audio'),
    async (req: AuthenticatedRequest, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: 'Supabase server credentials are not configured.' });
        return;
      }

      const transcript = req.body?.transcript ? String(req.body.transcript).trim() : '';
      const languageHint = req.body?.language ? String(req.body.language) : 'auto';
      const audioFile = req.file;

      if (!transcript && !audioFile) {
        res.status(400).json({ error: 'Provide spoken audio or a voice transcript to parse.' });
        return;
      }

      const parsed = await runMultilingualVoiceAgent(admin, {
        transcript,
        languageHint,
        audioBuffer: audioFile?.buffer,
        audioMimeType: audioFile?.mimetype,
      });

      res.json({ parsed });
    },
  );

  // Mark Notification Read
  router.patch('/notifications/:id/read', requireAuth, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }
    const { error } = await admin
      .from('notifications')
      .update({ is_read: true })
      .eq('id', req.params.id)
      .eq('user_id', req.authUser!.id);
    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ ok: true });
  });

  // AI Agent Command Center Telemetry (all 10 agents from real agent_tasks rows)
  router.get('/agents/telemetry', requireAuth, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }

    const isStaff = ['admin', 'staff'].includes(req.authUser!.role);
    const { data: tasks, error } = await admin
      .from('agent_tasks')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(isStaff ? 150 : 250);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    let rows = tasks || [];

    if (!isStaff) {
      const uid = req.authUser!.id;
      const [{ data: ownLost }, { data: ownFound }] = await Promise.all([
        admin.from('lost_items').select('id').eq('user_id', uid),
        admin.from('found_items').select('id').eq('user_id', uid),
      ]);

      const lostIds = (ownLost || []).map((r) => r.id);
      const foundIds = (ownFound || []).map((r) => r.id);
      const ownedItemIds = new Set<string>([...lostIds, ...foundIds]);
      const ownedMatchIds = new Set<string>();

      if (lostIds.length > 0 || foundIds.length > 0) {
        const matchQueries = [];
        if (lostIds.length > 0) {
          matchQueries.push(admin.from('ai_matches').select('id').in('lost_item_id', lostIds));
        }
        if (foundIds.length > 0) {
          matchQueries.push(admin.from('ai_matches').select('id').in('found_item_id', foundIds));
        }
        const matchResults = await Promise.all(matchQueries);
        for (const resItem of matchResults) {
          for (const row of resItem.data || []) {
            ownedMatchIds.add(row.id);
          }
        }
      }

      rows = rows.filter((t) => {
        if (t.related_item_id && ownedItemIds.has(t.related_item_id)) return true;
        if (t.related_match_id && ownedMatchIds.has(t.related_match_id)) return true;
        const summary = (t.input_summary || {}) as Record<string, unknown>;
        return summary.userId === uid || summary.claimantId === uid;
      });
    }
    const agentNames = [
      'image_intelligence',
      'semantic_matching',
      'ownership_verification',
      'location_time',
      'recovery_coordinator',
      'fraud_detection',
      'campus_intelligence',
      'multilingual_assistant',
      'analytics_intelligence',
      'recovery_prediction',
    ] as const;

    const summary = agentNames.map((name) => {
      const subset = rows.filter((t) => t.agent_name === name);
      const completed = subset.filter((t) => t.status === 'completed').length;
      const fallback = subset.filter((t) => t.status === 'fallback').length;
      const failed = subset.filter((t) => t.status === 'failed').length;
      const running = subset.filter((t) => t.status === 'running' || t.status === 'queued').length;
      const durations = subset.map((t) => t.duration_ms).filter((d): d is number => typeof d === 'number');
      const avgDurationMs =
        durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0;
      const lastTask = subset[0] || null;
      return {
        agent_name: name,
        total: subset.length,
        completed,
        fallback,
        failed,
        running,
        avgDurationMs,
        lastStatus: lastTask?.status || 'idle',
        lastActivityAt: lastTask?.created_at || null,
        lastOutput: lastTask?.output_summary || null,
        lastError: lastTask?.error_message || null,
      };
    });

    res.json({ summary, tasks: rows.slice(0, 60) });
  });

  // Trigger Specialist Intelligence Agents (Agents 6, 7, 9, 10) on demand
  router.post(
    '/agents/run-specialist',
    rateLimit(15, 60_000),
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: 'Supabase server credentials are not configured.' });
        return;
      }

      const { agent } = req.body || {};
      if (!['fraud_detection', 'campus_intelligence', 'analytics_intelligence', 'recovery_prediction'].includes(agent)) {
        res.status(400).json({ error: 'Unsupported specialist agent.' });
        return;
      }

      if (agent === 'fraud_detection') {
        const result = await runFraudDetectionAgent(
          admin,
          ['admin', 'staff'].includes(req.authUser!.role)
            ? {}
            : { claimantId: req.authUser!.id },
        );
        res.json({ agent, result });
        return;
      }

      if (agent === 'campus_intelligence') {
        const result = await runCampusIntelligenceAgent(admin);
        res.json({ agent, result });
        return;
      }

      if (agent === 'analytics_intelligence') {
        const result = await runAnalyticsIntelligenceAgent(admin);
        res.json({ agent, result });
        return;
      }

      const result = await runRecoveryPredictionAgent(
        admin,
        ['admin', 'staff'].includes(req.authUser!.role) ? {} : { userId: req.authUser!.id },
      );
      res.json({ agent, result });
    },
  );

  // Predictive & Smart Campus Analytics (computed from actual DB records)
  router.get('/analytics/campus', requireAuth, async (_req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }

    const [lostRes, foundRes, recRes] = await Promise.all([
      admin.from('lost_items').select('id, category, location_zone, created_at, status'),
      admin.from('found_items').select('id, category, location_zone, created_at, status'),
      admin.from('recovery_records').select('returned_at, lost_item_id'),
    ]);

    const analyticsErr = lostRes.error || foundRes.error || recRes.error;
    if (analyticsErr) {
      res.status(500).json({ error: `Campus analytics query failed: ${analyticsErr.message}` });
      return;
    }

    const lost = lostRes.data || [];
    const found = foundRes.data || [];
    const recs = recRes.data || [];

    const categoryCounts: Record<string, { lost: number; found: number }> = {};
    const zoneCounts: Record<string, { lost: number; found: number; recovered: number }> = {};
    const lostZoneById = new Map<string, string>();
    const lostCreatedById = new Map<string, number>();

    for (const item of lost) {
      lostZoneById.set(item.id, item.location_zone);
      lostCreatedById.set(item.id, new Date(item.created_at).getTime());
      if (!categoryCounts[item.category]) categoryCounts[item.category] = { lost: 0, found: 0 };
      categoryCounts[item.category].lost += 1;
      if (!zoneCounts[item.location_zone]) zoneCounts[item.location_zone] = { lost: 0, found: 0, recovered: 0 };
      zoneCounts[item.location_zone].lost += 1;
    }

    for (const item of found) {
      if (!categoryCounts[item.category]) categoryCounts[item.category] = { lost: 0, found: 0 };
      categoryCounts[item.category].found += 1;
      if (!zoneCounts[item.location_zone]) zoneCounts[item.location_zone] = { lost: 0, found: 0, recovered: 0 };
      zoneCounts[item.location_zone].found += 1;
    }

    const recoveryHours: number[] = [];
    for (const r of recs) {
      const zName = lostZoneById.get(r.lost_item_id);
      if (zName && zoneCounts[zName]) {
        zoneCounts[zName].recovered += 1;
      }
      const startMs = lostCreatedById.get(r.lost_item_id);
      if (startMs) {
        const hrs = (new Date(r.returned_at).getTime() - startMs) / 3600000;
        if (hrs >= 0) recoveryHours.push(hrs);
      }
    }

    const hotspots = CAMPUS_ZONES.map((z) => {
      const counts = zoneCounts[z.name] || { lost: 0, found: 0, recovered: 0 };
      const total = counts.lost + counts.found;
      return {
        ...z,
        lost: counts.lost,
        found: counts.found,
        recovered: counts.recovered,
        total,
        riskLevel: total >= 5 ? 'high' : total >= 2 ? 'elevated' : 'normal',
      };
    });

    const unclaimedCount = found.filter((f) => f.status === 'unclaimed' || f.status === 'submitted').length;
    const recoveryRatePct =
      lost.length > 0 ? Math.min(100, Math.round((recs.length / lost.length) * 100)) : 0;
    const avgRecoveryHours =
      recoveryHours.length > 0
        ? Number((recoveryHours.reduce((a, b) => a + b, 0) / recoveryHours.length).toFixed(1))
        : null;

    res.json({
      categories: Object.entries(categoryCounts).map(([category, counts]) => ({
        category,
        ...counts,
      })),
      hotspots,
      totalRecovered: recs.length,
      historicalSummary: {
        totalLost: lost.length,
        totalFound: found.length,
        unclaimedCount,
        recoveryRatePct,
        avgRecoveryHours,
      },
    });
  });

  // Found Item Discovery Catalog (sanitized: never exposes private_notes)
  router.get('/found-items', requireAuth, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }

    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || 'All');
    const location = String(req.query.location || 'All');
    const dateRange = String(req.query.dateRange || 'all');
    const sort = String(req.query.sort || 'newest');
    const limit = Math.min(48, Math.max(1, Number(req.query.limit || 12)));
    const offset = Math.max(0, Number(req.query.offset || 0));

    let query = admin
      .from('found_items')
      .select(
        'id, user_id, institution_id, item_name, category, description, brand, color, visible_condition, safe_storage_location, found_location, location_zone, found_at, contact_preference, status, is_high_value, created_at, updated_at',
      )
      .in('status', ['submitted', 'analyzing', 'matched', 'unclaimed']);

    if (category && category !== 'All') {
      query = query.eq('category', category);
    }
    if (location && location !== 'All') {
      query = query.eq('location_zone', location);
    }
    if (dateRange === '24h' || dateRange === '7d' || dateRange === '30d') {
      const days = dateRange === '24h' ? 1 : dateRange === '7d' ? 7 : 30;
      const sinceIso = new Date(Date.now() - days * 86400000).toISOString();
      query = query.gte('found_at', sinceIso);
    }

    const { data: rows, error } = await query
      .order(sort === 'name' ? 'item_name' : 'found_at', {
        ascending: sort === 'oldest' || sort === 'name',
      })
      .limit(200);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    let filtered = rows || [];
    if (q) {
      filtered = filtered.filter((item) => {
        const hay = `${item.item_name} ${item.category} ${item.description} ${item.brand || ''} ${item.color || ''} ${item.location_zone} ${item.found_location}`.toLowerCase();
        return hay.includes(q);
      });
    }

    const total = filtered.length;
    const paged = filtered.slice(offset, offset + limit);

    // Attach signed URLs strictly for items the user is authorized to inspect (own upload, admin, or matched)
    const uid = req.authUser!.id;
    const isAdmin = req.authUser!.role === 'admin';
    const pagedIds = paged.map((p) => p.id);

    const authorizedFoundIds = new Set<string>();
    if (!isAdmin && pagedIds.length > 0) {
      const [{ data: myLost }, { data: matchRows }] = await Promise.all([
        admin.from('lost_items').select('id').eq('user_id', uid),
        admin.from('ai_matches').select('lost_item_id, found_item_id').in('found_item_id', pagedIds),
      ]);
      const myLostSet = new Set((myLost || []).map((l) => l.id));
      for (const m of matchRows || []) {
        if (myLostSet.has(m.lost_item_id)) {
          authorizedFoundIds.add(m.found_item_id);
        }
      }
    }

    let imagesByFound: Record<string, Array<Record<string, unknown>>> = {};
    if (pagedIds.length > 0) {
      const { data: imgs } = await admin
        .from('item_images')
        .select('id, found_item_id, uploader_id, storage_bucket, storage_path, mime_type, size_bytes, is_primary, created_at')
        .in('found_item_id', pagedIds);

      for (const img of imgs || []) {
        const fid = String(img.found_item_id || '');
        if (!fid) continue;
        const canView = isAdmin || img.uploader_id === uid || authorizedFoundIds.has(fid);
        let signedUrl: string | null = null;
        if (canView) {
          const { data: signed } = await admin.storage
            .from(img.storage_bucket)
            .createSignedUrl(img.storage_path, 3600);
          signedUrl = signed?.signedUrl || null;
        }
        if (!imagesByFound[fid]) imagesByFound[fid] = [];
        imagesByFound[fid].push({ ...img, signed_url: signedUrl });
      }
    }

    res.json({
      items: paged.map((item) => ({
        ...item,
        images: imagesByFound[item.id] || [],
      })),
      total,
      hasMore: offset + paged.length < total,
    });
  });

  // Initiate secure ownership claim & blind verification for a discovered found item
  router.post(
    '/found-items/:foundItemId/claim',
    rateLimit(10, 60_000),
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const admin = getSupabaseAdmin();
      if (!admin) {
        res.status(503).json({ error: 'Supabase server credentials are not configured.' });
        return;
      }

      const { foundItemId } = req.params;
      const { lost_item_id, claim_note } = req.body || {};

      const { data: foundItem } = await admin
        .from('found_items')
        .select('*')
        .eq('id', foundItemId)
        .maybeSingle();

      if (!foundItem) {
        res.status(404).json({ error: 'Found item not found.' });
        return;
      }
      if (foundItem.user_id === req.authUser!.id) {
        res.status(400).json({ error: 'You cannot file an ownership claim on an item you reported as found.' });
        return;
      }

      let lostItem: Record<string, unknown> | null = null;

      if (lost_item_id) {
        const { data: existingLost } = await admin
          .from('lost_items')
          .select('*')
          .eq('id', lost_item_id)
          .eq('user_id', req.authUser!.id)
          .maybeSingle();
        if (!existingLost) {
          res.status(404).json({ error: 'Selected lost report was not found in your account.' });
          return;
        }
        lostItem = existingLost;
      } else {
        const noteText = String(claim_note || '').trim();
        if (noteText.length < 10) {
          res.status(400).json({
            error: 'Select one of your lost reports or enter at least 10 characters describing your lost item to start verification.',
          });
          return;
        }
        const { data: createdLost, error: lostErr } = await admin
          .from('lost_items')
          .insert({
            user_id: req.authUser!.id,
            item_name: foundItem.item_name,
            category: foundItem.category,
            description: noteText,
            brand: foundItem.brand || null,
            color: foundItem.color || null,
            last_seen_location: foundItem.found_location,
            location_zone: foundItem.location_zone,
            latitude: foundItem.latitude,
            longitude: foundItem.longitude,
            lost_at: foundItem.found_at,
            contact_preference: 'in_app',
            is_high_value: Boolean(foundItem.is_high_value),
            status: 'verification_pending',
          })
          .select('*')
          .single();
        if (lostErr || !createdLost) {
          res.status(400).json({ error: lostErr?.message || 'Could not initiate claim report.' });
          return;
        }
        lostItem = createdLost;
      }

      if (!lostItem) {
        res.status(400).json({ error: 'Unable to resolve lost item record.' });
        return;
      }

      const lostId = String(lostItem.id);
      const { data: existingMatch } = await admin
        .from('ai_matches')
        .select('*')
        .eq('lost_item_id', lostId)
        .eq('found_item_id', foundItem.id)
        .maybeSingle();

      let matchRow = existingMatch;
      if (!matchRow) {
        const { data: createdMatch, error: mErr } = await admin
          .from('ai_matches')
          .insert({
            lost_item_id: lostId,
            found_item_id: foundItem.id,
            overall_score: 65,
            description_similarity: 65,
            category_score: 100,
            location_score: 80,
            time_score: 80,
            confidence_level: 'medium',
            explanation: 'User-initiated claim from Found Item Discovery; pending Agent 3 blind ownership verification.',
            status: 'verification_requested',
            created_by_agent: 'ownership_verification',
          })
          .select('*')
          .single();
        if (mErr || !createdMatch) {
          res.status(400).json({ error: mErr?.message || 'Could not create match record.' });
          return;
        }
        matchRow = createdMatch;
      } else {
        await admin
          .from('ai_matches')
          .update({ status: 'verification_requested' })
          .eq('id', matchRow.id);
      }

      const generated = await generateVerificationQuestions(admin, {
        matchId: matchRow.id,
        lostItem: lostItem as {
          id: string;
          item_name: string;
          category: string;
          description: string;
          identifying_features?: string | null;
          private_verification_notes?: string | null;
        },
        foundItem,
      });

      await Promise.all([
        admin.from('lost_items').update({ status: 'verification_pending' }).eq('id', lostId),
        admin.from('found_items').update({ status: 'verification_pending' }).eq('id', foundItem.id),
        admin.from('notifications').insert({
          user_id: foundItem.user_id,
          title: 'Ownership claim initiated',
          message: `A user requested ownership verification for "${foundItem.item_name}".`,
          type: 'verification_request',
          related_match_id: matchRow.id,
          related_item_id: foundItem.id,
        }),
      ]);

      res.status(201).json({
        matchId: matchRow.id,
        questionId: generated.questionRecordId,
        questions: generated.questions,
      });
    },
  );

  // ============================================================================
  // ADMIN ROUTES (Strictly protected by requireAdmin)
  // ============================================================================
  router.get('/admin/overview', requireAdmin, async (_req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }

    const [
      usersRes,
      lostRes,
      foundRes,
      matchesRes,
      verifRes,
      recoveryReqRes,
      recoveriesRes,
      activityRes,
      auditRes,
      configRes,
    ] = await Promise.all([
      admin.from('profiles').select('*').order('created_at', { ascending: false }),
      admin.from('lost_items').select('*').order('created_at', { ascending: false }).limit(60),
      admin.from('found_items').select('*').order('created_at', { ascending: false }).limit(60),
      admin.from('ai_matches').select('*').order('created_at', { ascending: false }).limit(60),
      admin.from('verification_responses').select('*').order('created_at', { ascending: false }).limit(60),
      admin.from('recovery_requests').select('*').order('created_at', { ascending: false }).limit(60),
      admin.from('recovery_records').select('*').order('returned_at', { ascending: false }).limit(60),
      admin.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(60),
      admin.from('admin_audit_logs').select('*').order('created_at', { ascending: false }).limit(60),
      admin.from('matching_config').select('*').eq('id', 'default').maybeSingle(),
    ]);

    const adminErr =
      usersRes.error ||
      lostRes.error ||
      foundRes.error ||
      matchesRes.error ||
      verifRes.error ||
      recoveryReqRes.error ||
      recoveriesRes.error ||
      activityRes.error ||
      auditRes.error ||
      configRes.error;
    if (adminErr) {
      res.status(500).json({ error: `Admin query failed: ${adminErr.message}` });
      return;
    }

    const users = usersRes.data;
    const lost = lostRes.data;
    const found = foundRes.data;
    const matches = matchesRes.data;
    const verifications = verifRes.data;
    const recoveryRequests = recoveryReqRes.data;
    const recoveries = recoveriesRes.data;
    const activities = activityRes.data;
    const auditLogs = auditRes.data;
    const matchingConfig = configRes.data;

    const unclaimedCount = (found || []).filter((f) => f.status === 'unclaimed').length;
    const pendingRecoveries = (recoveryRequests || []).filter(
      (r) => !['completed', 'cancelled'].includes(r.status),
    ).length;
    const suspiciousCount = (verifications || []).filter(
      (v) => v.status === 'flagged_suspicious' || v.status === 'escalated',
    ).length;

    res.json({
      kpis: {
        totalUsers: (users || []).length,
        totalLost: (lost || []).length,
        totalFound: (found || []).length,
        successfulRecoveries: (recoveries || []).length,
        pendingRecoveries,
        unclaimedItems: unclaimedCount,
        suspiciousOrEscalated: suspiciousCount,
        totalMatches: (matches || []).length,
      },
      users: users || [],
      lostItems: lost || [],
      foundItems: found || [],
      matches: matches || [],
      verifications: verifications || [],
      recoveryRequests: recoveryRequests || [],
      recoveries: recoveries || [],
      activities: activities || [],
      auditLogs: auditLogs || [],
      matchingConfig: matchingConfig || {
        weight_image: 0.35,
        weight_description: 0.30,
        weight_category: 0.10,
        weight_location: 0.15,
        weight_time: 0.10,
        min_match_threshold: 45,
      },
    });
  });

  router.post('/admin/users/:userId/role', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }
    const { role } = req.body || {};
    if (!['student', 'staff', 'admin'].includes(role)) {
      res.status(400).json({ error: 'Invalid role.' });
      return;
    }

    const { data: prev } = await admin.from('profiles').select('role').eq('id', req.params.userId).single();
    const { data: updated, error } = await admin
      .from('profiles')
      .update({ role })
      .eq('id', req.params.userId)
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await admin.from('admin_audit_logs').insert({
      admin_id: req.authUser!.id,
      action: 'update_user_role',
      target_table: 'profiles',
      target_id: req.params.userId,
      previous_state: prev,
      new_state: { role },
    });

    res.json({ user: updated });
  });

  router.post('/admin/verifications/:responseId/decision', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }

    const { decision, reason } = req.body || {};
    if (!['verified', 'rejected'].includes(decision)) {
      res.status(400).json({ error: 'Decision must be verified or rejected.' });
      return;
    }

    const { data: vr } = await admin
      .from('verification_responses')
      .select('*')
      .eq('id', req.params.responseId)
      .single();

    if (!vr) {
      res.status(404).json({ error: 'Verification response not found.' });
      return;
    }

    const { data: updated, error } = await admin
      .from('verification_responses')
      .update({
        status: decision,
        reviewed_by: req.authUser!.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', vr.id)
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    const { data: match } = await admin.from('ai_matches').select('*').eq('id', vr.match_id).single();

    if (decision === 'verified' && match) {
      const { data: foundItem } = await admin
        .from('found_items')
        .select('user_id, safe_storage_location')
        .eq('id', match.found_item_id)
        .single();
      const codes = generateHandoverCodes();
      await admin.from('recovery_requests').insert({
        match_id: match.id,
        claimant_id: vr.claimant_id,
        finder_id: foundItem?.user_id || req.authUser!.id,
        verification_response_id: vr.id,
        pickup_location: foundItem?.safe_storage_location || 'Student Union Security Desk',
        handover_code: codes.handoverCode,
        qr_token: codes.qrToken,
        status: 'awaiting_schedule',
      });
      await Promise.all([
        admin.from('ai_matches').update({ status: 'verified' }).eq('id', match.id),
        admin.from('lost_items').update({ status: 'verified' }).eq('id', match.lost_item_id),
        admin.from('found_items').update({ status: 'verified' }).eq('id', match.found_item_id),
      ]);
    } else if (decision === 'rejected' && match) {
      await admin.from('ai_matches').update({ status: 'rejected' }).eq('id', match.id);
    }

    await Promise.all([
      admin.from('notifications').insert({
        user_id: vr.claimant_id,
        title: `Ownership claim ${decision}`,
        message: reason || `An administrator reviewed your claim and marked it as ${decision}.`,
        type: 'verification_result',
        related_match_id: vr.match_id,
      }),
      admin.from('admin_audit_logs').insert({
        admin_id: req.authUser!.id,
        action: `verification_${decision}`,
        target_table: 'verification_responses',
        target_id: vr.id,
        previous_state: { status: vr.status },
        new_state: { status: decision },
        reason: reason || null,
      }),
    ]);

    res.json({ verification: updated });
  });

  router.put('/admin/matching-config', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }

    const {
      weight_image,
      weight_description,
      weight_category,
      weight_location,
      weight_time,
      min_match_threshold,
    } = req.body || {};

    const { data, error } = await admin
      .from('matching_config')
      .upsert({
        id: 'default',
        weight_image: Number(weight_image ?? 0.35),
        weight_description: Number(weight_description ?? 0.30),
        weight_category: Number(weight_category ?? 0.10),
        weight_location: Number(weight_location ?? 0.15),
        weight_time: Number(weight_time ?? 0.10),
        min_match_threshold: Number(min_match_threshold ?? 45),
        updated_by: req.authUser!.id,
        updated_at: new Date().toISOString(),
      })
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await admin.from('admin_audit_logs').insert({
      admin_id: req.authUser!.id,
      action: 'update_matching_weights',
      target_table: 'matching_config',
      new_state: data,
    });

    res.json({ matchingConfig: data });
  });

  router.patch('/admin/items/:itemType/:itemId/status', requireAdmin, async (req: AuthenticatedRequest, res) => {
    const admin = getSupabaseAdmin();
    if (!admin) {
      res.status(503).json({ error: 'Supabase server credentials are not configured.' });
      return;
    }

    const { itemType, itemId } = req.params;
    const { status } = req.body || {};

    if (!['lost', 'found'].includes(itemType)) {
      res.status(400).json({ error: 'Invalid item type.' });
      return;
    }

    const allowedLost = ['submitted', 'analyzing', 'matched', 'verification_pending', 'verified', 'recovery_scheduled', 'returned', 'closed'];
    const allowedFound = ['submitted', 'analyzing', 'matched', 'verification_pending', 'verified', 'recovery_scheduled', 'returned', 'unclaimed', 'closed'];
    const valid = itemType === 'lost' ? allowedLost.includes(status) : allowedFound.includes(status);

    if (!valid) {
      res.status(400).json({ error: 'Invalid status for item type.' });
      return;
    }

    const table = itemType === 'lost' ? 'lost_items' : 'found_items';
    const { data: prev } = await admin.from(table).select('status').eq('id', itemId).maybeSingle();
    if (!prev) {
      res.status(404).json({ error: 'Item not found.' });
      return;
    }

    const { data: updated, error } = await admin
      .from(table)
      .update({ status })
      .eq('id', itemId)
      .select('*')
      .single();

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await admin.from('admin_audit_logs').insert({
      admin_id: req.authUser!.id,
      action: `update_${itemType}_status`,
      target_table: table,
      target_id: itemId,
      previous_state: prev,
      new_state: { status },
    });

    res.json({ item: updated });
  });

  return router;
}
