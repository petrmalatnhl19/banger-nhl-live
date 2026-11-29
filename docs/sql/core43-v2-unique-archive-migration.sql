-- Review-only migration candidate. Apply only after separate production approval.
-- Existing V1 rows remain unaffected. Duplicate V2 rows cause migration failure.
BEGIN;
CREATE UNIQUE INDEX core43_shadow_archive_one_v2_per_game_model
ON public.nhl_core43_shadow_capture_archive (game_id, model_version)
WHERE (payload ->> 'serializationVersion') = 'rfc8785-v2';
-- Server-only readiness probe; inspect the live catalog, not a configuration flag.
CREATE FUNCTION public.core43_v2_archive_guard() RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $guard$
 SELECT EXISTS (
 SELECT 1 FROM pg_catalog.pg_index i
 JOIN pg_catalog.pg_class c ON c.oid=i.indexrelid
 WHERE i.indrelid='public.nhl_core43_shadow_capture_archive'::regclass
 AND c.relname='core43_shadow_archive_one_v2_per_game_model'
 AND i.indisunique AND i.indisvalid AND i.indisready AND i.indislive
 AND i.indnkeyatts=2 AND i.indnatts=2
 AND pg_catalog.pg_get_indexdef(i.indexrelid,1,true)='game_id'
 AND pg_catalog.pg_get_indexdef(i.indexrelid,2,true)='model_version'
 AND pg_catalog.pg_get_expr(i.indpred,i.indrelid)= '((payload ->> ''serializationVersion''::text) = ''rfc8785-v2''::text)'
 );
$guard$;
REVOKE ALL ON FUNCTION public.core43_v2_archive_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.core43_v2_archive_guard() TO service_role;
CREATE FUNCTION public.core43_v2_archive_insert(archive_row jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $atomic$
DECLARE r public.nhl_core43_shadow_capture_archive%ROWTYPE;
BEGIN
 LOCK TABLE public.nhl_core43_shadow_capture_archive IN ROW EXCLUSIVE MODE;
 IF public.core43_v2_archive_guard() IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'archive_database_guard_unverified';
 END IF;
 r := pg_catalog.jsonb_populate_record(NULL::public.nhl_core43_shadow_capture_archive, archive_row);
 IF r.payload->>'serializationVersion' IS DISTINCT FROM 'rfc8785-v2'
 OR r.production IS DISTINCT FROM false OR r.experimental IS DISTINCT FROM true
 OR r.kickoff_at - pg_catalog.clock_timestamp() NOT BETWEEN interval '45 minutes' AND interval '75 minutes'
 OR r.kickoff_at - r.predicted_at NOT BETWEEN interval '45 minutes' AND interval '75 minutes'
 OR r.kickoff_at - r.frozen_at NOT BETWEEN interval '45 minutes' AND interval '75 minutes'
 THEN RAISE EXCEPTION 'invalid_v2_archive_row'; END IF;
 INSERT INTO public.nhl_core43_shadow_capture_archive
 (game_id,model_version,predicted_at,frozen_at,kickoff_at,capture_sha256,source_archive_id,payload,production,experimental)
 VALUES (r.game_id,r.model_version,r.predicted_at,r.frozen_at,r.kickoff_at,r.capture_sha256,r.source_archive_id,r.payload,r.production,r.experimental)
 ON CONFLICT (game_id,model_version) WHERE (payload->>'serializationVersion')='rfc8785-v2' DO NOTHING;
 RETURN FOUND;
END;
$atomic$;
REVOKE ALL ON FUNCTION public.core43_v2_archive_insert(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.core43_v2_archive_insert(jsonb) TO service_role;
COMMIT;
