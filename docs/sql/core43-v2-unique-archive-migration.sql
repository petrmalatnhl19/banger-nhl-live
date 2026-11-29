-- Review-only migration candidate. Apply only after separate production approval.
-- Existing V1 rows remain unaffected. Duplicate V2 rows cause migration failure.
BEGIN;
CREATE UNIQUE INDEX core43_shadow_archive_one_v2_per_game_model
ON public.nhl_core43_shadow_capture_archive (game_id, model_version)
WHERE (payload ->> 'serializationVersion') = 'rfc8785-v2';
COMMIT;
