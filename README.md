# FindIt AI — Autonomous Lost & Found Ecosystem

FindIt AI is a full-stack lost-and-found platform powered by Supabase (Auth, PostgreSQL, Storage, Realtime, RLS) and a five-agent server-side Gemini AI workflow (`@google/genai`).

## Environment Variables

Copy `.env.example` or configure these variables in AI Studio **Settings > Secrets**:

- `SUPABASE_URL`: `https://agcuyzyrwagbxbsgxsqk.supabase.co`
- `VITE_SUPABASE_URL`: `https://agcuyzyrwagbxbsgxsqk.supabase.co`
- `SUPABASE_PUBLISHABLE_KEY` / `VITE_SUPABASE_PUBLISHABLE_KEY`: Your Supabase anon/publishable key
- `SUPABASE_SECRET_KEY`: Your Supabase service_role secret key (**server-side only**, never prefix with `VITE_`)
- `SUPABASE_JWKS_URL`: `https://agcuyzyrwagbxbsgxsqk.supabase.co/auth/v1/.well-known/jwks.json`
- `GEMINI_API_KEY`: Server-side Gemini API key (optional; deterministic fallback executes cleanly if omitted)

## Database & Storage Setup (Supabase SQL Editor)

Execute the three migration scripts in order inside your Supabase project SQL Editor:

1. `supabase/migrations/001_initial_schema.sql` — Creates all 13 tables (`profiles`, `lost_items`, `found_items`, `item_images`, `ai_matches`, `verification_questions`, `verification_responses`, `notifications`, `recovery_requests`, `recovery_records`, `agent_tasks`, `activity_logs`, `admin_audit_logs`), `matching_config`, indexes, triggers, and Realtime publications.
2. `supabase/migrations/002_rls_policies.sql` — Enables strict Row Level Security, role-escalation prevention, and PostgreSQL column-level revocation (`REVOKE SELECT (expected_facts)`).
3. `supabase/migrations/003_storage_buckets.sql` — Provisions private buckets (`lost-item-images`, `found-item-images`, `profile-images`) with 5MB / MIME restrictions and user-folder policies.

To promote an initial administrator account:

```sql
UPDATE public.profiles SET role = 'admin' WHERE email = 'your-admin@university.edu';
```

## Build & Deployment

```bash
npm install
npm run build
npm start
```

The Express server (`server.ts` compiled to `server.js`) serves both the authenticated `/api/*` endpoints and the built Vite SPA on port `3000`.
