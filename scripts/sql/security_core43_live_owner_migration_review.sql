-- REVIEW ONLY. Not an automatic migration. Transaction intentionally rolls back.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
LOCK TABLE public.nhl_core43_schedule_snapshots,public.nhl_prediction_archive,public.nhl_core43_shadow_inputs,public.nhl_core43_starter_evidence IN SHARE MODE;
DO $$ BEGIN
IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='core43_view_reader') THEN RAISE EXCEPTION 'role already exists'; END IF;
IF EXISTS (SELECT 1 FROM pg_class WHERE oid IN ('public.core43_verified_starter_evidence'::regclass,'public.core43_verified_shadow_inputs'::regclass,'public.core43_shadow_predictions_v1'::regclass,'public.core43_shadow_preview_v1'::regclass,'public.nhl_core43_public_schedule_evidence'::regclass) AND pg_get_userbyid(relowner)<>'postgres') THEN RAISE EXCEPTION 'unexpected view owner'; END IF;
END $$;
CREATE TEMP TABLE before_core43_verified_starter_evidence AS SELECT * FROM public.core43_verified_starter_evidence;
CREATE TEMP TABLE before_core43_verified_shadow_inputs AS SELECT * FROM public.core43_verified_shadow_inputs;
CREATE TEMP TABLE before_core43_shadow_predictions_v1 AS SELECT * FROM public.core43_shadow_predictions_v1;
CREATE TEMP TABLE before_core43_shadow_preview_v1 AS SELECT * FROM public.core43_shadow_preview_v1;
CREATE TEMP TABLE before_nhl_core43_public_schedule_evidence AS SELECT * FROM public.nhl_core43_public_schedule_evidence;
REVOKE ALL ON public.nhl_core43_shadow_inputs FROM PUBLIC,anon,authenticated;
CREATE ROLE core43_view_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION;
GRANT USAGE ON SCHEMA public TO core43_view_reader;
GRANT CREATE ON SCHEMA public TO core43_view_reader;
GRANT SELECT (away_team,game_id,home_team,kickoff_at) ON public.nhl_core43_schedule_snapshots TO core43_view_reader;
CREATE POLICY core43_reader_select ON public.nhl_core43_schedule_snapshots FOR SELECT TO core43_view_reader USING (true);
GRANT SELECT (away_team,core42_away,core42_home,core42_predicted_at,game_date,game_id,home_team,status) ON public.nhl_prediction_archive TO core43_view_reader;
CREATE POLICY core43_reader_select ON public.nhl_prediction_archive FOR SELECT TO core43_view_reader USING (true);
GRANT SELECT (captured_at,game_id,goalie_id,goalie_name,gsax,gsax_fetched_at,prediction_at,readiness,shots_against,side,starter_published_at,starter_status,starter_verified_at,team_code) ON public.nhl_core43_shadow_inputs TO core43_view_reader;
CREATE POLICY core43_reader_select ON public.nhl_core43_shadow_inputs FOR SELECT TO core43_view_reader USING (true);
GRANT SELECT (article_text,created_at,evidence_status,game_id,goalie_id,id,observed_at,source_name,source_published_at,source_snapshot_at,source_url,team_code,verified_at) ON public.nhl_core43_starter_evidence TO core43_view_reader;
CREATE POLICY core43_reader_select ON public.nhl_core43_starter_evidence FOR SELECT TO core43_view_reader USING (true);
ALTER VIEW public.core43_verified_starter_evidence OWNER TO core43_view_reader;
ALTER VIEW public.core43_verified_shadow_inputs OWNER TO core43_view_reader;
ALTER VIEW public.core43_shadow_predictions_v1 OWNER TO core43_view_reader;
ALTER VIEW public.core43_shadow_preview_v1 OWNER TO core43_view_reader;
ALTER VIEW public.nhl_core43_public_schedule_evidence OWNER TO core43_view_reader;
REVOKE CREATE ON SCHEMA public FROM core43_view_reader;

DO $$ BEGIN IF EXISTS ((SELECT * FROM public.core43_verified_starter_evidence EXCEPT ALL SELECT * FROM before_core43_verified_starter_evidence) UNION ALL (SELECT * FROM before_core43_verified_starter_evidence EXCEPT ALL SELECT * FROM public.core43_verified_starter_evidence)) THEN RAISE EXCEPTION 'parity core43_verified_starter_evidence'; END IF; END $$;
DO $$ BEGIN IF EXISTS ((SELECT * FROM public.core43_verified_shadow_inputs EXCEPT ALL SELECT * FROM before_core43_verified_shadow_inputs) UNION ALL (SELECT * FROM before_core43_verified_shadow_inputs EXCEPT ALL SELECT * FROM public.core43_verified_shadow_inputs)) THEN RAISE EXCEPTION 'parity core43_verified_shadow_inputs'; END IF; END $$;
DO $$ BEGIN IF EXISTS ((SELECT * FROM public.core43_shadow_predictions_v1 EXCEPT ALL SELECT * FROM before_core43_shadow_predictions_v1) UNION ALL (SELECT * FROM before_core43_shadow_predictions_v1 EXCEPT ALL SELECT * FROM public.core43_shadow_predictions_v1)) THEN RAISE EXCEPTION 'parity core43_shadow_predictions_v1'; END IF; END $$;
DO $$ BEGIN IF EXISTS ((SELECT * FROM public.core43_shadow_preview_v1 EXCEPT ALL SELECT * FROM before_core43_shadow_preview_v1) UNION ALL (SELECT * FROM before_core43_shadow_preview_v1 EXCEPT ALL SELECT * FROM public.core43_shadow_preview_v1)) THEN RAISE EXCEPTION 'parity core43_shadow_preview_v1'; END IF; END $$;
DO $$ BEGIN IF EXISTS ((SELECT * FROM public.nhl_core43_public_schedule_evidence EXCEPT ALL SELECT * FROM before_nhl_core43_public_schedule_evidence) UNION ALL (SELECT * FROM before_nhl_core43_public_schedule_evidence EXCEPT ALL SELECT * FROM public.nhl_core43_public_schedule_evidence)) THEN RAISE EXCEPTION 'parity nhl_core43_public_schedule_evidence'; END IF; END $$;
ROLLBACK;
