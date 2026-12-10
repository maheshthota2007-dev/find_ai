-- FindIt AI: Rerunnable PostgreSQL Schema, Ownership, Permission, Sequence, Function, and RLS Repair (005)
-- Fixes 42501 ("permission denied for table matching_config" and related tables/sequences)
-- Safe to rerun: never drops tables, never deletes data, never disables Row Level Security.

-- 1. Schema usage grants
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

-- 2. Lock down PUBLIC & anon roles (public endpoints & auth go through controlled backend routes / Auth service)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon;
REVOKE ALL ON ALL ROUTINES IN SCHEMA public FROM PUBLIC, anon;

-- 3. Safely verify/standardize table ownership to postgres when executed with owner/superuser privileges
DO $$
DECLARE
  tbl TEXT;
  core_tables TEXT[] := ARRAY[
    'profiles', 'lost_items', 'found_items', 'item_images', 'ai_matches',
    'verification_questions', 'verification_responses', 'notifications',
    'recovery_requests', 'recovery_records', 'agent_tasks',
    'activity_logs', 'admin_audit_logs', 'matching_config', 'organizations'
  ];
BEGIN
  FOREACH tbl IN ARRAY core_tables LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      BEGIN
        EXECUTE format('ALTER TABLE public.%I OWNER TO postgres', tbl);
      EXCEPTION WHEN insufficient_privilege OR undefined_object THEN
        NULL;
      END;
    END IF;
  END LOOP;
END $$;

-- 4. Grant full backend service_role privileges across existing tables, sequences, and routines
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA public TO service_role;

-- Ensure future tables/sequences/routines created by postgres or current role stay accessible to service_role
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

-- 5. Least-privilege table, column & sequence grants for authenticated users (enforced further by RLS & triggers)
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;

GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.lost_items, public.found_items TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.item_images TO authenticated;
GRANT UPDATE (is_primary) ON public.item_images TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.verification_responses TO authenticated;
GRANT SELECT, DELETE ON public.notifications TO authenticated;
GRANT UPDATE (is_read) ON public.notifications TO authenticated;
GRANT SELECT, UPDATE ON public.recovery_requests, public.matching_config TO authenticated;
GRANT SELECT ON
  public.ai_matches,
  public.recovery_records,
  public.agent_tasks,
  public.activity_logs,
  public.admin_audit_logs
TO authenticated;

DO $$
BEGIN
  IF to_regclass('public.organizations') IS NOT NULL THEN
    GRANT SELECT, INSERT, UPDATE ON public.organizations TO authenticated;
    ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
  END IF;
END $$;

-- Strict column-level protection: never allow direct authenticated reads of verification_questions.expected_facts
REVOKE ALL ON public.verification_questions FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON public.verification_questions TO service_role;
GRANT SELECT (id, match_id, lost_item_id, found_item_id, questions, generated_by, created_at)
  ON public.verification_questions TO authenticated;

-- Sequence usage for authenticated inserts where defaults or serials are used
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- 6. Repair security functions & protected-column triggers (fixed search_path, locked down execution)
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

-- Uses SECURITY INVOKER so current_user reflects the real caller role (not the function owner).
CREATE OR REPLACE FUNCTION public.prevent_role_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (auth.uid() IS NULL AND current_user IN ('postgres', 'supabase_admin', 'service_role')) THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Protected profile columns cannot be modified' USING ERRCODE = '42501';
  END IF;

  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'Unauthorized role change' USING ERRCODE = '42501';
  END IF;

  IF NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Email address cannot be modified directly' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_role_escalation() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_prevent_role_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_role_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_role_escalation();

CREATE OR REPLACE FUNCTION public.protect_item_system_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (auth.uid() IS NULL AND current_user IN ('postgres', 'supabase_admin', 'service_role'))
     OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.ai_analysis IS DISTINCT FROM OLD.ai_analysis
     OR NEW.embedding_vector IS DISTINCT FROM OLD.embedding_vector
     OR NEW.is_high_value IS DISTINCT FROM OLD.is_high_value
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Protected system columns on items cannot be modified' USING ERRCODE = '42501';
  END IF;

  IF TG_TABLE_NAME = 'lost_items' AND NEW.duplicate_of IS DISTINCT FROM OLD.duplicate_of THEN
    RAISE EXCEPTION 'Protected duplicate_of column cannot be modified' USING ERRCODE = '42501';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status
     AND NEW.status IN ('matched', 'verified', 'recovery_scheduled', 'returned') THEN
    RAISE EXCEPTION 'Workflow status transition requires verified system authorization' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_item_system_columns() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_protect_lost_items_columns ON public.lost_items;
CREATE TRIGGER trg_protect_lost_items_columns
  BEFORE UPDATE ON public.lost_items
  FOR EACH ROW EXECUTE FUNCTION public.protect_item_system_columns();

DROP TRIGGER IF EXISTS trg_protect_found_items_columns ON public.found_items;
CREATE TRIGGER trg_protect_found_items_columns
  BEFORE UPDATE ON public.found_items
  FOR EACH ROW EXECUTE FUNCTION public.protect_item_system_columns();

CREATE OR REPLACE FUNCTION public.protect_recovery_request_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (auth.uid() IS NULL AND current_user IN ('postgres', 'supabase_admin', 'service_role'))
     OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.match_id IS DISTINCT FROM OLD.match_id
     OR NEW.claimant_id IS DISTINCT FROM OLD.claimant_id
     OR NEW.finder_id IS DISTINCT FROM OLD.finder_id
     OR NEW.verification_response_id IS DISTINCT FROM OLD.verification_response_id
     OR NEW.handover_code IS DISTINCT FROM OLD.handover_code
     OR NEW.qr_token IS DISTINCT FROM OLD.qr_token
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Protected recovery verification columns cannot be modified by participants' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_recovery_request_columns() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_protect_recovery_request_columns ON public.recovery_requests;
CREATE TRIGGER trg_protect_recovery_request_columns
  BEFORE UPDATE ON public.recovery_requests
  FOR EACH ROW EXECUTE FUNCTION public.protect_recovery_request_columns();

-- Ensure server-only RLS diagnostic RPC exists for /api/health
CREATE OR REPLACE FUNCTION public.get_rls_status()
RETURNS TABLE (
  table_name TEXT,
  rls_enabled BOOLEAN,
  policy_count BIGINT
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public, pg_catalog, pg_temp
AS $$
  SELECT
    t.tablename::text AS table_name,
    t.rowsecurity AS rls_enabled,
    COUNT(p.policyname) AS policy_count
  FROM pg_catalog.pg_tables t
  LEFT JOIN pg_catalog.pg_policies p
    ON p.schemaname = t.schemaname AND p.tablename = t.tablename
  WHERE t.schemaname = 'public'
    AND t.tablename IN (
      'profiles', 'lost_items', 'found_items', 'item_images', 'ai_matches',
      'verification_questions', 'verification_responses', 'notifications',
      'recovery_requests', 'recovery_records', 'agent_tasks',
      'activity_logs', 'admin_audit_logs', 'matching_config'
    )
  GROUP BY t.tablename, t.rowsecurity
  ORDER BY t.tablename;
$$;

REVOKE ALL ON FUNCTION public.get_rls_status() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_rls_status() TO service_role;

DO $$
BEGIN
  IF to_regprocedure('public.handle_new_user()') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
  END IF;
END $$;

-- 7. Guarantee Row Level Security remains strictly enabled on all 14 core tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lost_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.found_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recovery_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recovery_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matching_config ENABLE ROW LEVEL SECURITY;

-- 8. Synchronize hardened RLS policies across all 14 core tables (zero duplicates)
-- 8.1 profiles
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid() AND role = 'student');

DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_own_or_admin" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());

-- 8.2 lost_items
DROP POLICY IF EXISTS "lost_items_select_own_or_admin" ON public.lost_items;
CREATE POLICY "lost_items_select_own_or_admin" ON public.lost_items
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "lost_items_insert_own" ON public.lost_items;
CREATE POLICY "lost_items_insert_own" ON public.lost_items
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND status = 'submitted');

DROP POLICY IF EXISTS "lost_items_update_own_or_admin" ON public.lost_items;
CREATE POLICY "lost_items_update_own_or_admin" ON public.lost_items
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "lost_items_delete_own_or_admin" ON public.lost_items;
CREATE POLICY "lost_items_delete_own_or_admin" ON public.lost_items
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

-- 8.3 found_items
DROP POLICY IF EXISTS "found_items_select_own_or_admin" ON public.found_items;
CREATE POLICY "found_items_select_own_or_admin" ON public.found_items
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "found_items_insert_own" ON public.found_items;
CREATE POLICY "found_items_insert_own" ON public.found_items
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND status = 'submitted');

DROP POLICY IF EXISTS "found_items_update_own_or_admin" ON public.found_items;
CREATE POLICY "found_items_update_own_or_admin" ON public.found_items
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "found_items_delete_own_or_admin" ON public.found_items;
CREATE POLICY "found_items_delete_own_or_admin" ON public.found_items
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

-- 8.4 item_images
DROP POLICY IF EXISTS "item_images_select_authorized" ON public.item_images;
CREATE POLICY "item_images_select_authorized" ON public.item_images
  FOR SELECT TO authenticated
  USING (
    uploader_id = auth.uid()
    OR public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.ai_matches m
      JOIN public.lost_items l ON l.id = m.lost_item_id
      JOIN public.found_items f ON f.id = m.found_item_id
      WHERE (item_images.lost_item_id = l.id OR item_images.found_item_id = f.id)
        AND (l.user_id = auth.uid() OR f.user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "item_images_insert_own" ON public.item_images;
CREATE POLICY "item_images_insert_own" ON public.item_images
  FOR INSERT TO authenticated
  WITH CHECK (uploader_id = auth.uid());

DROP POLICY IF EXISTS "item_images_update_own" ON public.item_images;
CREATE POLICY "item_images_update_own" ON public.item_images
  FOR UPDATE TO authenticated
  USING (uploader_id = auth.uid() OR public.is_admin())
  WITH CHECK (uploader_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "item_images_delete_own_or_admin" ON public.item_images;
CREATE POLICY "item_images_delete_own_or_admin" ON public.item_images
  FOR DELETE TO authenticated
  USING (uploader_id = auth.uid() OR public.is_admin());

-- 8.5 ai_matches
DROP POLICY IF EXISTS "ai_matches_select_participant_or_admin" ON public.ai_matches;
CREATE POLICY "ai_matches_select_participant_or_admin" ON public.ai_matches
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.lost_items l WHERE l.id = ai_matches.lost_item_id AND l.user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.found_items f WHERE f.id = ai_matches.found_item_id AND f.user_id = auth.uid())
  );

-- 8.6 verification_questions
DROP POLICY IF EXISTS "verification_questions_select_claimant_or_admin" ON public.verification_questions;
CREATE POLICY "verification_questions_select_claimant_or_admin" ON public.verification_questions
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.lost_items l WHERE l.id = verification_questions.lost_item_id AND l.user_id = auth.uid())
  );

-- 8.7 verification_responses
DROP POLICY IF EXISTS "verification_responses_select_own_or_admin" ON public.verification_responses;
CREATE POLICY "verification_responses_select_own_or_admin" ON public.verification_responses
  FOR SELECT TO authenticated
  USING (claimant_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "verification_responses_insert_own" ON public.verification_responses;
CREATE POLICY "verification_responses_insert_own" ON public.verification_responses
  FOR INSERT TO authenticated
  WITH CHECK (
    claimant_id = auth.uid()
    AND status = 'pending'
    AND confidence_score = 0
    AND (ai_assessment IS NULL OR ai_assessment = '{}'::jsonb)
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.ai_matches m
      JOIN public.lost_items l ON l.id = m.lost_item_id
      WHERE m.id = verification_responses.match_id
        AND l.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "verification_responses_update_admin" ON public.verification_responses;
CREATE POLICY "verification_responses_update_admin" ON public.verification_responses
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 8.8 notifications
DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
CREATE POLICY "notifications_select_own" ON public.notifications
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_update_own" ON public.notifications
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "notifications_delete_own" ON public.notifications;
CREATE POLICY "notifications_delete_own" ON public.notifications
  FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

-- 8.9 recovery_requests
DROP POLICY IF EXISTS "recovery_requests_select_participant_or_admin" ON public.recovery_requests;
CREATE POLICY "recovery_requests_select_participant_or_admin" ON public.recovery_requests
  FOR SELECT TO authenticated
  USING (claimant_id = auth.uid() OR finder_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "recovery_requests_update_participant_or_admin" ON public.recovery_requests;
CREATE POLICY "recovery_requests_update_participant_or_admin" ON public.recovery_requests
  FOR UPDATE TO authenticated
  USING (claimant_id = auth.uid() OR finder_id = auth.uid() OR public.is_admin())
  WITH CHECK (claimant_id = auth.uid() OR finder_id = auth.uid() OR public.is_admin());

-- 8.10 recovery_records
DROP POLICY IF EXISTS "recovery_records_select_participant_or_admin" ON public.recovery_records;
CREATE POLICY "recovery_records_select_participant_or_admin" ON public.recovery_records
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid() OR handed_over_by = auth.uid() OR public.is_admin());

-- 8.11 agent_tasks
DROP POLICY IF EXISTS "agent_tasks_select_own_or_admin" ON public.agent_tasks;
CREATE POLICY "agent_tasks_select_own_or_admin" ON public.agent_tasks
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (SELECT 1 FROM public.lost_items l WHERE l.id = agent_tasks.related_item_id AND l.user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.found_items f WHERE f.id = agent_tasks.related_item_id AND f.user_id = auth.uid())
  );

-- 8.12 activity_logs
DROP POLICY IF EXISTS "activity_logs_select_own_or_admin" ON public.activity_logs;
CREATE POLICY "activity_logs_select_own_or_admin" ON public.activity_logs
  FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

-- 8.13 admin_audit_logs
DROP POLICY IF EXISTS "admin_audit_logs_admin_only" ON public.admin_audit_logs;
DROP POLICY IF EXISTS "admin_audit_logs_select_admin" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_logs_select_admin" ON public.admin_audit_logs
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- 8.14 matching_config
DROP POLICY IF EXISTS "matching_config_select_authenticated" ON public.matching_config;
DROP POLICY IF EXISTS "matching_config_select_admin" ON public.matching_config;
CREATE POLICY "matching_config_select_admin" ON public.matching_config
  FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "matching_config_update_admin" ON public.matching_config;
CREATE POLICY "matching_config_update_admin" ON public.matching_config
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 9. Ensure default matching_config row exists without overwriting tuned weights
INSERT INTO public.matching_config (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- 10. Ensure Realtime publication includes live user & workflow tables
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

-- 11. Reload PostgREST schema & privilege cache immediately
NOTIFY pgrst, 'reload schema';
