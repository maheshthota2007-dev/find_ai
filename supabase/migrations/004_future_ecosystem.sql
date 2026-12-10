-- FindIt AI 2030: Rerunnable Multi-Organization & 10-Agent Ecosystem Migration
-- Preserves all existing tables and data; safely extends constraints, organizations, and columns.

-- 1. Multi-organization / multi-venue directory (Universities, Airports, Transit, Hospitals, Corporate, Smart Cities)
CREATE TABLE IF NOT EXISTS public.organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sector_type TEXT NOT NULL CHECK (
    sector_type IN (
      'university',
      'airport',
      'railway',
      'mall',
      'hospital',
      'corporate',
      'hotel',
      'stadium',
      'conference',
      'transit',
      'smart_city'
    )
  ),
  city TEXT NOT NULL DEFAULT 'Campus Metro',
  zones_config JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.organizations (id, name, sector_type, city)
VALUES
  ('main-campus', 'Pacific Ridge University', 'university', 'Stanford Corridor'),
  ('skyport-intl', 'SkyPort International Airport', 'airport', 'Terminal 1-3 Operations'),
  ('metro-central', 'Central Rail & Transit Hub', 'railway', 'Downtown Concourse'),
  ('civic-medical', 'Civic Medical & Conference Center', 'hospital', 'Medical District')
ON CONFLICT (id) DO NOTHING;

-- 2. Extend existing item and profile tables with multi-organization & language columns
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS preferred_language TEXT NOT NULL DEFAULT 'en';
ALTER TABLE public.lost_items ADD COLUMN IF NOT EXISTS institution_id TEXT NOT NULL DEFAULT 'main-campus';
ALTER TABLE public.found_items ADD COLUMN IF NOT EXISTS institution_id TEXT NOT NULL DEFAULT 'main-campus';
ALTER TABLE public.agent_tasks ADD COLUMN IF NOT EXISTS institution_id TEXT NOT NULL DEFAULT 'main-campus';

CREATE INDEX IF NOT EXISTS idx_lost_items_institution ON public.lost_items(institution_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_found_items_institution ON public.found_items(institution_id, created_at DESC);

-- 3. Safely expand agent_tasks.agent_name CHECK constraint to support Agents 1–10
DO $$
DECLARE
  c_name TEXT;
BEGIN
  FOR c_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'agent_tasks'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%agent_name%'
  LOOP
    EXECUTE format('ALTER TABLE public.agent_tasks DROP CONSTRAINT IF EXISTS %I', c_name);
  END LOOP;
END $$;

ALTER TABLE public.agent_tasks
  ADD CONSTRAINT agent_tasks_agent_name_check CHECK (
    agent_name IN (
      'image_intelligence',
      'semantic_matching',
      'ownership_verification',
      'location_time',
      'recovery_coordinator',
      'fraud_detection',
      'campus_intelligence',
      'multilingual_assistant',
      'analytics_intelligence',
      'recovery_prediction'
    )
  );

-- 4. RLS & Grants for organizations
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON public.organizations TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.organizations TO authenticated;

DROP POLICY IF EXISTS "organizations_select_authenticated" ON public.organizations;
CREATE POLICY "organizations_select_authenticated" ON public.organizations
  FOR SELECT TO authenticated
  USING (is_active = TRUE OR public.is_admin());

DROP POLICY IF EXISTS "organizations_admin_manage" ON public.organizations;
CREATE POLICY "organizations_admin_manage" ON public.organizations
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP TRIGGER IF EXISTS trg_organizations_updated_at ON public.organizations;
CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
