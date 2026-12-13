DO $archive_acl$
DECLARE
 archive_table CONSTANT regclass := 'public.nhl_core43_shadow_capture_archive'::regclass;
BEGIN
 REVOKE TRUNCATE ON TABLE public.nhl_core43_shadow_capture_archive FROM PUBLIC, anon, authenticated, service_role;
 IF has_table_privilege('service_role', archive_table, 'TRUNCATE')
    OR has_table_privilege('anon', archive_table, 'TRUNCATE')
    OR has_table_privilege('authenticated', archive_table, 'TRUNCATE')
    OR NOT has_table_privilege('service_role', archive_table, 'INSERT')
    OR NOT has_table_privilege('service_role', archive_table, 'SELECT')
    OR NOT has_function_privilege('service_role', 'public.core43_v2_archive_insert(jsonb)', 'EXECUTE')
    OR public.core43_v2_archive_guard() IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'CORE 4.3 archive privilege verification failed';
 END IF;
END;
$archive_acl$;
