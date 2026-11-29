-- Review-only rollback. Disable automatic and manual writes before rollback.
-- Removes only the additional V2 uniqueness index; never modifies archive rows.
BEGIN;
DROP FUNCTION public.core43_v2_archive_guard();
DROP INDEX public.core43_shadow_archive_one_v2_per_game_model;
COMMIT;
