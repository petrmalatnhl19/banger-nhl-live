-- REVIEW ONLY. Reverse candidate after an explicitly authorized deployment.
BEGIN;
SET LOCAL lock_timeout='3s';
ALTER VIEW public.core43_verified_starter_evidence OWNER TO postgres;
ALTER VIEW public.core43_verified_shadow_inputs OWNER TO postgres;
ALTER VIEW public.core43_shadow_predictions_v1 OWNER TO postgres;
ALTER VIEW public.core43_shadow_preview_v1 OWNER TO postgres;
ALTER VIEW public.nhl_core43_public_schedule_evidence OWNER TO postgres;
DROP POLICY core43_reader_select ON public.nhl_core43_schedule_snapshots;
DROP POLICY core43_reader_select ON public.nhl_prediction_archive;
DROP POLICY core43_reader_select ON public.nhl_core43_shadow_inputs;
DROP POLICY core43_reader_select ON public.nhl_core43_starter_evidence;
DROP OWNED BY core43_view_reader;
DROP ROLE core43_view_reader;
GRANT SELECT,INSERT,UPDATE,DELETE,REFERENCES,TRIGGER ON public.nhl_core43_shadow_inputs TO anon,authenticated;
ROLLBACK;
