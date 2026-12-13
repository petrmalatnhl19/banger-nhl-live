-- Run ONLY against disposable PostgreSQL.
\set ON_ERROR_STOP on
INSERT INTO public.nhl_core43_shadow_capture_archive(game_id,model_version,predicted_at,frozen_at,kickoff_at,capture_sha256,source_archive_id,payload)
SELECT 'test-v1','m',now()-interval '10 seconds',now(),now()+interval '60 minutes',repeat('a',64),'test','{}'::jsonb;
\i docs/sql/core43-v2-unique-archive-migration.sql
DO $guardtest$ BEGIN IF public.core43_v2_archive_guard() IS DISTINCT FROM true THEN RAISE EXCEPTION 'guard not ready'; END IF; END $guardtest$;
INSERT INTO public.nhl_core43_shadow_capture_archive(game_id,model_version,predicted_at,frozen_at,kickoff_at,capture_sha256,source_archive_id,payload)
SELECT 'test-v1','m',now()-interval '9 seconds',now(),now()+interval '60 minutes',repeat('b',64),'test','{}'::jsonb;
INSERT INTO public.nhl_core43_shadow_capture_archive(game_id,model_version,predicted_at,frozen_at,kickoff_at,capture_sha256,source_archive_id,payload)
SELECT 'test-v1','m',now()-interval '8 seconds',now(),now()+interval '60 minutes',repeat('c',64),'test','{"serializationVersion":"rfc8785-v2"}'::jsonb;
DO $$
BEGIN
 BEGIN
 INSERT INTO public.nhl_core43_shadow_capture_archive(game_id,model_version,predicted_at,frozen_at,kickoff_at,capture_sha256,source_archive_id,payload)
 SELECT 'test-v1','m',now()-interval '7 seconds',now(),now()+interval '60 minutes',repeat('d',64),'test','{"serializationVersion":"rfc8785-v2"}'::jsonb;
 RAISE EXCEPTION 'duplicate V2 unexpectedly accepted';
 EXCEPTION WHEN unique_violation THEN
 IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname='core43_shadow_archive_one_v2_per_game_model') THEN RAISE; END IF;
 END;
 IF (SELECT count(*) FROM public.nhl_core43_shadow_capture_archive WHERE game_id='test-v1')<>3 THEN RAISE EXCEPTION 'unexpected row count'; END IF;
END $$;
INSERT INTO public.nhl_core43_shadow_capture_archive(game_id,model_version,predicted_at,frozen_at,kickoff_at,capture_sha256,source_archive_id,payload)
SELECT 'test-v1','m2',now(),now(),now()+interval '60 minutes',repeat('e',64),'test','{"serializationVersion":"rfc8785-v2"}'::jsonb;
\i docs/sql/core43-v2-unique-archive-rollback.sql
DO $$ BEGIN
 IF (SELECT count(*) FROM public.nhl_core43_shadow_capture_archive)<>4 THEN RAISE EXCEPTION 'rollback changed rows'; END IF;
 IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname='core43_shadow_archive_one_v2_per_game_model') THEN RAISE EXCEPTION 'rollback failed'; END IF;
END $$;
\i docs/sql/core43-v2-unique-archive-migration.sql

DO $$ BEGIN IF has_function_privilege('anon','public.core43_v2_archive_guard()','EXECUTE') OR has_function_privilege('authenticated','public.core43_v2_archive_guard()','EXECUTE') THEN RAISE EXCEPTION 'guard exposed'; END IF; END $$;

-- Exercise the migration using the same initial table grants as production.
GRANT SELECT, INSERT, TRUNCATE ON public.nhl_core43_shadow_capture_archive TO service_role;
\i supabase/migrations/20261213200223_core43_archive_revoke_truncate.sql
BEGIN;
SET LOCAL ROLE service_role;
LOCK TABLE public.nhl_core43_shadow_capture_archive IN ROW EXCLUSIVE MODE;
DO $acl_test$
BEGIN
 IF public.core43_v2_archive_guard() IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'service role cannot verify the archive guard';
 END IF;
 IF has_table_privilege('public.nhl_core43_shadow_capture_archive', 'TRUNCATE') THEN
  RAISE EXCEPTION 'service role can still truncate the archive';
 END IF;
END;
$acl_test$;
ROLLBACK;

DO $rpc_test$
DECLARE r jsonb;
BEGIN
 r := jsonb_build_object('game_id','rpc-test','model_version','m','predicted_at',now(),'frozen_at',now(),'kickoff_at',now()+interval '60 minutes','capture_sha256',repeat('a',64),'source_archive_id','test','payload',jsonb_build_object('serializationVersion','rfc8785-v2'),'production',false,'experimental',true);
 IF public.core43_v2_archive_insert(r) IS DISTINCT FROM true THEN RAISE EXCEPTION 'first RPC insert failed'; END IF;
 IF public.core43_v2_archive_insert(r) IS DISTINCT FROM false THEN RAISE EXCEPTION 'duplicate RPC accepted'; END IF;
 IF (SELECT count(*) FROM public.nhl_core43_shadow_capture_archive WHERE game_id='rpc-test')<>1 THEN RAISE EXCEPTION 'RPC row count mismatch'; END IF;
 IF has_function_privilege('anon','public.core43_v2_archive_insert(jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.core43_v2_archive_insert(jsonb)','EXECUTE') THEN RAISE EXCEPTION 'RPC exposed'; END IF;
END;
$rpc_test$;
BEGIN;
DROP INDEX public.core43_shadow_archive_one_v2_per_game_model;
DO $missing$
BEGIN
 BEGIN
 PERFORM public.core43_v2_archive_insert('{}'::jsonb);
 RAISE EXCEPTION 'missing guard accepted';
 EXCEPTION WHEN raise_exception THEN
 IF SQLERRM <> 'archive_database_guard_unverified' THEN RAISE; END IF;
 END;
END;
$missing$;
ROLLBACK;
