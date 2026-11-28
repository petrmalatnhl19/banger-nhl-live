-- Manual review only; never automatically deploy. COMMIT requires separate approval.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='public.nhl_core43_shadow_inputs'::regclass AND relrowsecurity AND pg_get_userbyid(relowner)='postgres') OR EXISTS (SELECT 1 FROM pg_policy WHERE polrelid='public.nhl_core43_shadow_inputs'::regclass) OR EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.nhl_core43_shadow_inputs'::regclass AND attacl IS NOT NULL) THEN RAISE EXCEPTION 'unexpected source security configuration'; END IF;
END $$;
DO $$ BEGIN
IF EXISTS (SELECT 1 FROM (SELECT r,p FROM unnest(ARRAY['anon','authenticated']) r CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','REFERENCES','TRIGGER','MAINTAIN','TRUNCATE']) p WHERE has_table_privilege(r,'public.nhl_core43_shadow_inputs',p) IS DISTINCT FROM (false)) mismatch) THEN RAISE EXCEPTION 'unexpected public privileges'; END IF;
IF EXISTS (SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','REFERENCES','TRIGGER','MAINTAIN','TRUNCATE']) p WHERE NOT has_table_privilege('service_role','public.nhl_core43_shadow_inputs',p)) THEN RAISE EXCEPTION 'internal privileges missing'; END IF;
END $$;
GRANT SELECT,INSERT,UPDATE,DELETE,REFERENCES,TRIGGER,MAINTAIN ON public.nhl_core43_shadow_inputs TO anon,authenticated;
DO $$ BEGIN
IF EXISTS (SELECT 1 FROM (SELECT r,p FROM unnest(ARRAY['anon','authenticated']) r CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','REFERENCES','TRIGGER','MAINTAIN','TRUNCATE']) p WHERE has_table_privilege(r,'public.nhl_core43_shadow_inputs',p) IS DISTINCT FROM (p <> 'TRUNCATE')) mismatch) THEN RAISE EXCEPTION 'unexpected public privileges'; END IF;
IF EXISTS (SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','REFERENCES','TRIGGER','MAINTAIN','TRUNCATE']) p WHERE NOT has_table_privilege('service_role','public.nhl_core43_shadow_inputs',p)) THEN RAISE EXCEPTION 'internal privileges missing'; END IF;
END $$;
ROLLBACK;
