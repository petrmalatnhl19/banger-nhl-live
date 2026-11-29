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
COMMIT;
