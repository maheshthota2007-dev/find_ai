-- FindIt AI: Rerunnable Initial PostgreSQL Schema Migration
-- Preserves existing data and safely ensures all 14 tables, columns, indexes, triggers, and Realtime publications exist.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'staff', 'admin')),
  department TEXT DEFAULT 'General Campus',
  campus_zone TEXT DEFAULT 'Main Quad',
  phone TEXT,
  contact_preference TEXT NOT NULL DEFAULT 'in_app' CHECK (contact_preference IN ('in_app', 'email', 'phone')),
  institution_id TEXT NOT NULL DEFAULT 'main-campus',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS institution_id TEXT NOT NULL DEFAULT 'main-campus';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS campus_zone TEXT DEFAULT 'Main Quad';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS contact_preference TEXT NOT NULL DEFAULT 'in_app';

-- 2. lost_items
CREATE TABLE IF NOT EXISTS public.lost_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  item_name TEXT NOT NULL CHECK (char_length(item_name) >= 2 AND char_length(item_name) <= 140),
  category TEXT NOT NULL CHECK (category IN ('Electronics', 'Documents & IDs', 'Keys & Access Cards', 'Bags & Backpacks', 'Wallets & Cash', 'Accessories & Wearables', 'Books & Academic', 'Bottles & Gear', 'Other')),
  description TEXT NOT NULL CHECK (char_length(description) >= 10),
  brand TEXT,
  color TEXT,
  identifying_features TEXT,
  private_verification_notes TEXT,
  last_seen_location TEXT NOT NULL,
  location_zone TEXT NOT NULL DEFAULT 'Main Quad',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  lost_at TIMESTAMPTZ NOT NULL,
  contact_preference TEXT NOT NULL DEFAULT 'in_app' CHECK (contact_preference IN ('in_app', 'email', 'phone')),
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'analyzing', 'matched', 'verification_pending', 'verified', 'recovery_scheduled', 'returned', 'closed')),
  ai_analysis JSONB DEFAULT '{}'::jsonb,
  embedding_vector DOUBLE PRECISION[],
  duplicate_of UUID REFERENCES public.lost_items(id) ON DELETE SET NULL,
  is_high_value BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.lost_items ADD COLUMN IF NOT EXISTS is_high_value BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.lost_items ADD COLUMN IF NOT EXISTS duplicate_of UUID REFERENCES public.lost_items(id) ON DELETE SET NULL;

-- 3. found_items
CREATE TABLE IF NOT EXISTS public.found_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  item_name TEXT NOT NULL CHECK (char_length(item_name) >= 2 AND char_length(item_name) <= 140),
  category TEXT NOT NULL CHECK (category IN ('Electronics', 'Documents & IDs', 'Keys & Access Cards', 'Bags & Backpacks', 'Wallets & Cash', 'Accessories & Wearables', 'Books & Academic', 'Bottles & Gear', 'Other')),
  description TEXT NOT NULL CHECK (char_length(description) >= 10),
  brand TEXT,
  color TEXT,
  visible_condition TEXT NOT NULL DEFAULT 'Good',
  safe_storage_location TEXT NOT NULL,
  found_location TEXT NOT NULL,
  location_zone TEXT NOT NULL DEFAULT 'Main Quad',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  found_at TIMESTAMPTZ NOT NULL,
  contact_preference TEXT NOT NULL DEFAULT 'in_app' CHECK (contact_preference IN ('in_app', 'email', 'phone')),
  private_notes TEXT,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'analyzing', 'matched', 'verification_pending', 'verified', 'recovery_scheduled', 'returned', 'unclaimed', 'closed')),
  ai_analysis JSONB DEFAULT '{}'::jsonb,
  embedding_vector DOUBLE PRECISION[],
  is_high_value BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.found_items ADD COLUMN IF NOT EXISTS is_high_value BOOLEAN NOT NULL DEFAULT FALSE;

-- 4. item_images
CREATE TABLE IF NOT EXISTS public.item_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_type TEXT NOT NULL CHECK (item_type IN ('lost', 'found', 'profile')),
  lost_item_id UUID REFERENCES public.lost_items(id) ON DELETE CASCADE,
  found_item_id UUID REFERENCES public.found_items(id) ON DELETE CASCADE,
  uploader_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  storage_bucket TEXT NOT NULL CHECK (storage_bucket IN ('lost-item-images', 'found-item-images', 'profile-images')),
  storage_path TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  visual_features JSONB DEFAULT '{}'::jsonb,
  ocr_redacted_summary TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.item_images ADD COLUMN IF NOT EXISTS ocr_redacted_summary TEXT;

-- 5. ai_matches
CREATE TABLE IF NOT EXISTS public.ai_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lost_item_id UUID NOT NULL REFERENCES public.lost_items(id) ON DELETE CASCADE,
  found_item_id UUID NOT NULL REFERENCES public.found_items(id) ON DELETE CASCADE,
  overall_score NUMERIC(5,2) NOT NULL CHECK (overall_score >= 0 AND overall_score <= 100),
  image_similarity NUMERIC(5,2) NOT NULL DEFAULT 0,
  description_similarity NUMERIC(5,2) NOT NULL DEFAULT 0,
  category_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  location_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  time_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  brand_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  weights_used JSONB NOT NULL DEFAULT '{"image":0.35,"description":0.30,"category":0.10,"location":0.15,"time":0.10}'::jsonb,
  missing_signals TEXT[] NOT NULL DEFAULT '{}',
  confidence_level TEXT NOT NULL CHECK (confidence_level IN ('high', 'medium', 'low')),
  explanation TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'potential' CHECK (status IN ('potential', 'verification_requested', 'verified', 'rejected', 'escalated', 'recovered')),
  created_by_agent TEXT NOT NULL DEFAULT 'semantic_matching',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (lost_item_id, found_item_id)
);
ALTER TABLE public.ai_matches ADD COLUMN IF NOT EXISTS weights_used JSONB NOT NULL DEFAULT '{"image":0.35,"description":0.30,"category":0.10,"location":0.15,"time":0.10}'::jsonb;
ALTER TABLE public.ai_matches ADD COLUMN IF NOT EXISTS missing_signals TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.ai_matches ADD COLUMN IF NOT EXISTS brand_score NUMERIC(5,2) NOT NULL DEFAULT 0;

-- 6. verification_questions
CREATE TABLE IF NOT EXISTS public.verification_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.ai_matches(id) ON DELETE CASCADE,
  lost_item_id UUID NOT NULL REFERENCES public.lost_items(id) ON DELETE CASCADE,
  found_item_id UUID NOT NULL REFERENCES public.found_items(id) ON DELETE CASCADE,
  questions JSONB NOT NULL,
  expected_facts JSONB NOT NULL DEFAULT '{}'::jsonb,
  generated_by TEXT NOT NULL DEFAULT 'ownership_verification',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. verification_responses
CREATE TABLE IF NOT EXISTS public.verification_responses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES public.verification_questions(id) ON DELETE CASCADE,
  match_id UUID NOT NULL REFERENCES public.ai_matches(id) ON DELETE CASCADE,
  claimant_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  answers JSONB NOT NULL,
  ai_assessment JSONB DEFAULT '{}'::jsonb,
  confidence_score NUMERIC(5,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'flagged_suspicious', 'escalated', 'rejected')),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('match', 'verification_request', 'verification_result', 'recovery_appointment', 'item_returned', 'admin_update')),
  related_match_id UUID REFERENCES public.ai_matches(id) ON DELETE SET NULL,
  related_item_id UUID,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. recovery_requests
CREATE TABLE IF NOT EXISTS public.recovery_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.ai_matches(id) ON DELETE CASCADE,
  claimant_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  finder_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  verification_response_id UUID REFERENCES public.verification_responses(id) ON DELETE SET NULL,
  pickup_location TEXT NOT NULL DEFAULT 'Student Union Security Desk',
  scheduled_at TIMESTAMPTZ,
  handover_code TEXT NOT NULL,
  qr_token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'awaiting_schedule' CHECK (status IN ('pending_verification', 'awaiting_schedule', 'scheduled', 'confirmed_by_staff', 'completed', 'cancelled', 'disputed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. recovery_records
CREATE TABLE IF NOT EXISTS public.recovery_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recovery_request_id UUID NOT NULL REFERENCES public.recovery_requests(id) ON DELETE CASCADE,
  match_id UUID NOT NULL REFERENCES public.ai_matches(id) ON DELETE CASCADE,
  lost_item_id UUID NOT NULL REFERENCES public.lost_items(id) ON DELETE CASCADE,
  found_item_id UUID NOT NULL REFERENCES public.found_items(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  handed_over_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  pickup_location TEXT NOT NULL,
  handover_method TEXT NOT NULL DEFAULT 'qr_in_person',
  receipt_code TEXT NOT NULL UNIQUE,
  returned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT
);

-- 11. agent_tasks
CREATE TABLE IF NOT EXISTS public.agent_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_name TEXT NOT NULL CHECK (agent_name IN ('image_intelligence', 'semantic_matching', 'ownership_verification', 'location_time', 'recovery_coordinator')),
  task_type TEXT NOT NULL,
  related_item_id UUID,
  related_match_id UUID REFERENCES public.ai_matches(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed', 'fallback')),
  input_summary JSONB DEFAULT '{}'::jsonb,
  output_summary JSONB DEFAULT '{}'::jsonb,
  error_message TEXT,
  duration_ms INTEGER,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. activity_logs
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  action TEXT NOT NULL,
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. admin_audit_logs
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  target_table TEXT NOT NULL,
  target_id UUID,
  previous_state JSONB,
  new_state JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. matching_config
CREATE TABLE IF NOT EXISTS public.matching_config (
  id TEXT PRIMARY KEY DEFAULT 'default',
  weight_image NUMERIC(4,2) NOT NULL DEFAULT 0.35 CHECK (weight_image >= 0 AND weight_image <= 1),
  weight_description NUMERIC(4,2) NOT NULL DEFAULT 0.30 CHECK (weight_description >= 0 AND weight_description <= 1),
  weight_category NUMERIC(4,2) NOT NULL DEFAULT 0.10 CHECK (weight_category >= 0 AND weight_category <= 1),
  weight_location NUMERIC(4,2) NOT NULL DEFAULT 0.15 CHECK (weight_location >= 0 AND weight_location <= 1),
  weight_time NUMERIC(4,2) NOT NULL DEFAULT 0.10 CHECK (weight_time >= 0 AND weight_time <= 1),
  min_match_threshold NUMERIC(5,2) NOT NULL DEFAULT 45.00,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.matching_config (id) VALUES ('default') ON CONFLICT (id) DO NOTHING;

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_lost_items_user_status ON public.lost_items(user_id, status);
CREATE INDEX IF NOT EXISTS idx_lost_items_category_created ON public.lost_items(category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_found_items_user_status ON public.found_items(user_id, status);
CREATE INDEX IF NOT EXISTS idx_found_items_category_created ON public.found_items(category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_item_images_lost ON public.item_images(lost_item_id);
CREATE INDEX IF NOT EXISTS idx_item_images_found ON public.item_images(found_item_id);
CREATE INDEX IF NOT EXISTS idx_ai_matches_lost ON public.ai_matches(lost_item_id, overall_score DESC);
CREATE INDEX IF NOT EXISTS idx_ai_matches_found ON public.ai_matches(found_item_id, overall_score DESC);
CREATE INDEX IF NOT EXISTS idx_verification_questions_match ON public.verification_questions(match_id);
CREATE INDEX IF NOT EXISTS idx_verification_responses_match ON public.verification_responses(match_id, claimant_id);
CREATE INDEX IF NOT EXISTS idx_recovery_requests_match ON public.recovery_requests(match_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications(user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_tasks_agent_created ON public.agent_tasks(agent_name, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_user_created ON public.activity_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created ON public.admin_audit_logs(created_at DESC);

-- Updated_at trigger function (with explicit search_path)
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_lost_items_updated_at ON public.lost_items;
CREATE TRIGGER trg_lost_items_updated_at BEFORE UPDATE ON public.lost_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_found_items_updated_at ON public.found_items;
CREATE TRIGGER trg_found_items_updated_at BEFORE UPDATE ON public.found_items FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_ai_matches_updated_at ON public.ai_matches;
CREATE TRIGGER trg_ai_matches_updated_at BEFORE UPDATE ON public.ai_matches FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_recovery_requests_updated_at ON public.recovery_requests;
CREATE TRIGGER trg_recovery_requests_updated_at BEFORE UPDATE ON public.recovery_requests FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_matching_config_updated_at ON public.matching_config;
CREATE TRIGGER trg_matching_config_updated_at BEFORE UPDATE ON public.matching_config FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Automatically create profile on Supabase Auth signup / Google OAuth login (safe search_path)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, avatar_url, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(
      NULLIF(NEW.raw_user_meta_data->>'full_name', ''),
      NULLIF(NEW.raw_user_meta_data->>'name', ''),
      split_part(COALESCE(NEW.email, 'User'), '@', 1)
    ),
    COALESCE(
      NULLIF(NEW.raw_user_meta_data->>'avatar_url', ''),
      NULLIF(NEW.raw_user_meta_data->>'picture', '')
    ),
    'student'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Enable Supabase Realtime on live tables safely
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.ai_matches;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.agent_tasks;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.recovery_requests;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.lost_items;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.found_items;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Ensure PostgREST roles have explicit schema & table permissions (prevents 42501 permission denied)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon;
REVOKE ALL ON ALL ROUTINES IN SCHEMA public FROM PUBLIC, anon;

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON ROUTINES TO service_role;

DO $$
BEGIN
  EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role';
  EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role';
  EXECUTE 'ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON ROUTINES TO service_role';
EXCEPTION WHEN insufficient_privilege OR undefined_object THEN
  NULL;
END $$;

NOTIFY pgrst, 'reload schema';

