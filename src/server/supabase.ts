import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '../types/domain.ts';

export function getSupabaseUrl(): string {
  return (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://agcuyzyrwagbxbsgxsqk.supabase.co'
  );
}

export function getSupabasePublishableKey(): string {
  return (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    ''
  );
}

export function getSupabaseSecretKey(): string {
  return process.env.SUPABASE_SECRET_KEY || '';
}

export function getSupabaseJwksUrl(): string {
  return (
    process.env.SUPABASE_JWKS_URL ||
    `${getSupabaseUrl().replace(/\/$/, '')}/auth/v1/.well-known/jwks.json`
  );
}

let adminClient: SupabaseClient | null = null;
let adminKeyUsed = '';
let jwksSet: ReturnType<typeof createRemoteJWKSet> | null = null;

export function getSupabaseAdmin(): SupabaseClient | null {
  const url = getSupabaseUrl();
  const secretKey = getSupabaseSecretKey();
  if (!url || !secretKey) {
    return null;
  }
  if (!adminClient || adminKeyUsed !== secretKey) {
    adminKeyUsed = secretKey;
    adminClient = createClient(url, secretKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return adminClient;
}

function getJwks() {
  if (!jwksSet) {
    jwksSet = createRemoteJWKSet(new URL(getSupabaseJwksUrl()));
  }
  return jwksSet;
}

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  full_name: string;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}

export async function verifySupabaseBearer(authHeader?: string): Promise<AuthUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return null;
  }

  let userId: string | null = null;
  let email = '';
  let userMetadata: Record<string, unknown> = {};

  // Primary verification: Supabase JWKS asymmetric verification
  try {
    const { payload } = await jwtVerify(token, getJwks(), {
      issuer: `${getSupabaseUrl().replace(/\/$/, '')}/auth/v1`,
    });
    if (typeof payload.sub === 'string') {
      userId = payload.sub;
      email = typeof payload.email === 'string' ? payload.email : '';
      if (payload.user_metadata && typeof payload.user_metadata === 'object') {
        userMetadata = payload.user_metadata as Record<string, unknown>;
      }
    }
  } catch {
    // Fallback to Supabase Auth getUser when using symmetric/legacy project JWTs
    const admin = getSupabaseAdmin();
    if (admin) {
      const { data, error } = await admin.auth.getUser(token);
      if (!error && data.user) {
        userId = data.user.id;
        email = data.user.email || '';
        if (data.user.user_metadata && typeof data.user.user_metadata === 'object') {
          userMetadata = data.user.user_metadata as Record<string, unknown>;
        }
      }
    }
  }

  if (!userId) {
    return null;
  }

  const metaName =
    (typeof userMetadata.full_name === 'string' && userMetadata.full_name.trim()) ||
    (typeof userMetadata.name === 'string' && userMetadata.name.trim()) ||
    email.split('@')[0] ||
    'Campus Member';
  const metaAvatar =
    (typeof userMetadata.avatar_url === 'string' && userMetadata.avatar_url.trim()) ||
    (typeof userMetadata.picture === 'string' && userMetadata.picture.trim()) ||
    null;

  const admin = getSupabaseAdmin();
  if (!admin) {
    return {
      id: userId,
      email,
      role: 'student',
      full_name: metaName,
    };
  }

  const { data: profile, error: profileErr } = await admin
    .from('profiles')
    .select('id, email, full_name, role')
    .eq('id', userId)
    .maybeSingle();

  if (!profile && !profileErr) {
    // Ensure profile row exists if user signed up before trigger or via Google OAuth
    await admin
      .from('profiles')
      .upsert(
        {
          id: userId,
          email,
          full_name: metaName,
          avatar_url: metaAvatar,
          role: 'student',
        },
        { onConflict: 'id' },
      );
    return {
      id: userId,
      email,
      role: 'student',
      full_name: metaName,
    };
  }

  if (!profile) {
    return {
      id: userId,
      email,
      role: 'student',
      full_name: metaName,
    };
  }

  return {
    id: profile.id,
    email: profile.email || email,
    role: (profile.role as UserRole) || 'student',
    full_name: profile.full_name || metaName,
  };
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const user = await verifySupabaseBearer(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Invalid authentication session',
    });
  }
}

export async function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  await requireAuth(req, res, async () => {
    if (!req.authUser || req.authUser.role !== 'admin') {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    next();
  });
}
