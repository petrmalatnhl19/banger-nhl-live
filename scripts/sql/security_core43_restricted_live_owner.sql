\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE TABLE public.nhl_core43_schedule_snapshots(game_id bigint,kickoff_at timestamptz,away_team text,home_team text);
CREATE TABLE public.nhl_prediction_archive(game_id bigint,game_date date,away_team text,home_team text,status text,core42_away double precision,core42_home double precision,core42_predicted_at timestamptz);
CREATE TABLE public.nhl_core43_shadow_inputs(game_id bigint,side text,team_code text,goalie_name text,goalie_id text,prediction_at timestamptz,captured_at timestamptz,gsax numeric,shots_against integer,gsax_fetched_at timestamptz,starter_status text,starter_published_at timestamptz,starter_verified_at timestamptz,readiness text);
CREATE TABLE public.nhl_core43_starter_evidence(id bigint,game_id bigint,team_code text,goalie_id text,evidence_status text,source_name text,source_url text,source_published_at timestamptz,verified_at timestamptz,created_at timestamptz,article_text text,source_snapshot_at timestamptz,observed_at timestamptz);
CREATE VIEW public.core43_verified_starter_evidence WITH (security_invoker=false) AS SELECT id,
    game_id,
    team_code,
    goalie_id,
    evidence_status,
    source_name,
    source_url,
    source_published_at,
    verified_at,
    created_at,
    article_text,
    source_snapshot_at,
    observed_at
   FROM nhl_core43_starter_evidence e
  WHERE NULLIF(btrim(article_text), ''::text) IS NOT NULL AND evidence_status = 'confirmed'::text AND source_url ~ '^https://[^/]+/.+'::text AND goalie_id ~ '^[0-9]+$'::text AND (lower(source_name) <> 'rotowire'::text OR source_url ~ '^https://(www[.])?rotowire[.]com/hockey/headlines/[^/?#]+$'::text) AND source_published_at <= verified_at AND verified_at <= now() AND (observed_at >= source_published_at AND observed_at <= verified_at OR id = 1590740 AND observed_at IS NULL AND source_snapshot_at IS NULL) AND (source_snapshot_at IS NULL OR source_snapshot_at >= source_published_at AND source_snapshot_at <= observed_at) AND (EXISTS ( SELECT
           FROM nhl_core43_schedule_snapshots s
          WHERE s.game_id = e.game_id
          GROUP BY s.game_id
         HAVING bool_and(e.team_code = s.away_team OR e.team_code = s.home_team) AND count(DISTINCT ROW(s.away_team, s.home_team, s.kickoff_at)) = 1 AND min(s.kickoff_at) > e.verified_at));
CREATE VIEW public.core43_verified_shadow_inputs WITH (security_invoker=false) AS SELECT s.game_id,
    s.side,
    s.team_code,
    s.goalie_name,
    s.goalie_id,
    s.prediction_at,
    s.captured_at,
    s.gsax,
    s.shots_against,
    s.gsax_fetched_at,
        CASE
            WHEN v.ok THEN s.starter_status
            ELSE NULL::text
        END AS starter_status,
        CASE
            WHEN v.ok THEN s.starter_published_at
            ELSE NULL::timestamp with time zone
        END AS starter_published_at,
        CASE
            WHEN v.ok THEN s.starter_verified_at
            ELSE NULL::timestamp with time zone
        END AS starter_verified_at,
        CASE
            WHEN NOT v.ok AND (s.starter_status IS NOT NULL OR s.readiness = 'ready'::text) THEN 'missing_pregame_starter_evidence'::text
            ELSE s.readiness
        END AS readiness
   FROM nhl_core43_shadow_inputs s
     CROSS JOIN LATERAL ( SELECT (EXISTS ( SELECT
                   FROM core43_verified_starter_evidence e
                  WHERE e.game_id = s.game_id AND e.team_code = s.team_code AND e.goalie_id = s.goalie_id AND e.source_published_at = s.starter_published_at AND e.verified_at = s.starter_verified_at AND e.evidence_status = s.starter_status AND e.verified_at <= s.prediction_at)) AS ok) v;
INSERT INTO nhl_core43_schedule_snapshots VALUES (1,'2020-11-28 20:00Z','DAL','VGK'),(1,'2020-11-28 20:00Z','DAL','VGK'),(2,NULL,'DAL','VGK');
INSERT INTO nhl_prediction_archive VALUES (1,'2020-11-28','DAL','VGK','FINAL',3,2,'2020-11-28 19:00Z'),(2,'2020-11-28','DAL','VGK','FUT',NULL,2,'2020-11-28 19:00Z');
INSERT INTO nhl_core43_shadow_inputs VALUES
(1,'away','DAL','A','10','2020-11-28 19:00Z','2020-11-28 19:00Z',2,100,'2020-11-28 18:00Z','confirmed','2020-11-28 17:00Z','2020-11-28 18:00Z','ready'),
(1,'home','VGK','B','11','2020-11-28 19:00Z','2020-11-28 19:00Z',-1,100,'2020-11-28 18:00Z','confirmed','2020-11-28 17:00Z','2020-11-28 18:00Z','ready'),
(2,'away','DAL','C',NULL,'2020-11-28 19:00Z','2020-11-28 19:00Z',NULL,10,NULL,NULL,NULL,NULL,'missing');
INSERT INTO nhl_core43_starter_evidence VALUES
(1,1,'DAL','10','confirmed','rotowire','https://www.rotowire.com/hockey/headlines/a','2020-11-28 17:00Z','2020-11-28 18:00Z','2020-11-28 18:00Z','fixture',NULL,'2020-11-28 17:30Z'),
(2,1,'VGK','11','confirmed','rotowire','https://www.rotowire.com/hockey/headlines/b','2020-11-28 17:00Z','2020-11-28 18:00Z','2020-11-28 18:00Z','fixture',NULL,'2020-11-28 17:30Z'),
(3,1,'DAL','12','confirmed','rotowire','https://www.rotowire.com/hockey/headlines/c','2020-11-28 17:00Z','2020-11-28 21:00Z','2020-11-28 21:00Z','fixture',NULL,'2020-11-28 17:30Z');
DO $$ BEGIN IF EXISTS(SELECT 1 FROM core43_verified_starter_evidence WHERE id=3) THEN RAISE EXCEPTION 'postgame evidence accepted'; END IF; IF (SELECT count(*) FROM core43_verified_starter_evidence WHERE id IN (1,2)) <> 2 THEN RAISE EXCEPTION 'valid evidence missing'; END IF; END $$;
ALTER TABLE nhl_core43_schedule_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE nhl_core43_shadow_inputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE nhl_core43_starter_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE nhl_prediction_archive ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON nhl_prediction_archive TO anon,authenticated;
CREATE POLICY archive_read ON nhl_prediction_archive FOR SELECT TO anon,authenticated USING(true);
CREATE VIEW public.core43_shadow_predictions_v1  AS WITH inputs AS (
         SELECT nhl_core43_shadow_inputs.game_id,
            max(nhl_core43_shadow_inputs.gsax * 100.0 / NULLIF(nhl_core43_shadow_inputs.shots_against, 0)::numeric) FILTER (WHERE nhl_core43_shadow_inputs.side = 'away'::text) AS away_gsax_per100,
            max(nhl_core43_shadow_inputs.gsax * 100.0 / NULLIF(nhl_core43_shadow_inputs.shots_against, 0)::numeric) FILTER (WHERE nhl_core43_shadow_inputs.side = 'home'::text) AS home_gsax_per100,
            count(*) FILTER (WHERE nhl_core43_shadow_inputs.readiness = 'ready'::text) AS ready_sides,
            count(*) AS total_sides
           FROM core43_verified_shadow_inputs nhl_core43_shadow_inputs
          GROUP BY nhl_core43_shadow_inputs.game_id
        )
 SELECT a.game_id,
    a.game_date,
    a.away_team,
    a.home_team,
    a.status,
    a.core42_away,
    a.core42_home,
    i.away_gsax_per100,
    i.home_gsax_per100,
    i.ready_sides,
    i.total_sides,
        CASE
            WHEN i.ready_sides = 2 AND i.total_sides = 2 AND a.core42_away IS NOT NULL AND a.core42_home IS NOT NULL THEN round(GREATEST(0.4::double precision, LEAST(6.0::double precision, a.core42_away + GREATEST('-0.3'::numeric, LEAST(0.3, (i.away_gsax_per100 - i.home_gsax_per100) * 0.06))::double precision))::numeric, 3)
            ELSE NULL::numeric
        END AS core43_away,
        CASE
            WHEN i.ready_sides = 2 AND i.total_sides = 2 AND a.core42_away IS NOT NULL AND a.core42_home IS NOT NULL THEN round(GREATEST(0.4::double precision, LEAST(6.0::double precision, a.core42_home + GREATEST('-0.3'::numeric, LEAST(0.3, (i.home_gsax_per100 - i.away_gsax_per100) * 0.06))::double precision))::numeric, 3)
            ELSE NULL::numeric
        END AS core43_home,
        CASE
            WHEN i.ready_sides = 2 AND i.total_sides = 2 THEN 'experimental_ready'::text
            ELSE 'awaiting_verified_pregame_inputs'::text
        END AS experiment_status,
    'core43-shadow-gsax-v1-heuristic-unvalidated'::text AS model_version
   FROM nhl_prediction_archive a
     JOIN inputs i USING (game_id)
  WHERE a.core42_predicted_at IS NOT NULL;
GRANT SELECT ON public.core43_shadow_predictions_v1 TO anon,authenticated,service_role;
CREATE VIEW public.core43_shadow_preview_v1  AS WITH paired AS (
         SELECT nhl_core43_shadow_inputs.game_id,
            count(*) AS sides,
            count(*) FILTER (WHERE nhl_core43_shadow_inputs.goalie_id IS NOT NULL AND nhl_core43_shadow_inputs.gsax IS NOT NULL AND nhl_core43_shadow_inputs.shots_against >= 30 AND nhl_core43_shadow_inputs.gsax_fetched_at <= nhl_core43_shadow_inputs.prediction_at) AS valid_gsax_sides,
            max(nhl_core43_shadow_inputs.gsax * 100.0 / NULLIF(nhl_core43_shadow_inputs.shots_against, 0)::numeric) FILTER (WHERE nhl_core43_shadow_inputs.side = 'away'::text) AS away_gsax_per100,
            max(nhl_core43_shadow_inputs.gsax * 100.0 / NULLIF(nhl_core43_shadow_inputs.shots_against, 0)::numeric) FILTER (WHERE nhl_core43_shadow_inputs.side = 'home'::text) AS home_gsax_per100,
            count(*) FILTER (WHERE nhl_core43_shadow_inputs.starter_status = 'confirmed'::text) AS confirmed_sides
           FROM core43_verified_shadow_inputs nhl_core43_shadow_inputs
          GROUP BY nhl_core43_shadow_inputs.game_id
        )
 SELECT a.game_id,
    a.game_date,
    a.away_team,
    a.home_team,
    a.core42_predicted_at,
    p.away_gsax_per100,
    p.home_gsax_per100,
    p.confirmed_sides,
        CASE
            WHEN p.sides = 2 AND p.valid_gsax_sides = 2 AND a.core42_away IS NOT NULL THEN round(GREATEST(0.4::double precision, LEAST(6.0::double precision, a.core42_away + GREATEST('-0.3'::numeric, LEAST(0.3, (p.away_gsax_per100 - p.home_gsax_per100) * 0.06))::double precision))::numeric, 3)
            ELSE NULL::numeric
        END AS core43_preview_away,
        CASE
            WHEN p.sides = 2 AND p.valid_gsax_sides = 2 AND a.core42_home IS NOT NULL THEN round(GREATEST(0.4::double precision, LEAST(6.0::double precision, a.core42_home + GREATEST('-0.3'::numeric, LEAST(0.3, (p.home_gsax_per100 - p.away_gsax_per100) * 0.06))::double precision))::numeric, 3)
            ELSE NULL::numeric
        END AS core43_preview_home,
        CASE
            WHEN p.sides = 2 AND p.valid_gsax_sides = 2 THEN 'provisional_goalies_not_confirmed'::text
            ELSE 'missing_pregame_gsax'::text
        END AS preview_status,
    'core43-gsax-preview-v1-unvalidated'::text AS version
   FROM nhl_prediction_archive a
     JOIN paired p USING (game_id)
  WHERE a.core42_predicted_at IS NOT NULL;
GRANT SELECT ON public.core43_shadow_preview_v1 TO anon,authenticated,service_role;
CREATE VIEW public.nhl_core43_public_schedule_evidence WITH (security_barrier=true) AS SELECT DISTINCT game_id,
    kickoff_at,
    away_team,
    home_team
   FROM nhl_core43_schedule_snapshots
  WHERE game_id IS NOT NULL AND kickoff_at IS NOT NULL AND away_team IS NOT NULL AND home_team IS NOT NULL;
GRANT SELECT ON public.nhl_core43_public_schedule_evidence TO anon,authenticated,service_role;
ALTER ROLE service_role BYPASSRLS;
GRANT SELECT,INSERT,UPDATE,DELETE,REFERENCES,TRIGGER ON public.nhl_core43_shadow_inputs TO anon,authenticated;
GRANT ALL ON public.nhl_core43_shadow_inputs TO service_role;
GRANT SELECT ON public.core43_verified_shadow_inputs,public.core43_verified_starter_evidence TO service_role;
CREATE TEMP TABLE baseline_core43_shadow_predictions_v1 AS SELECT * FROM public.core43_shadow_predictions_v1;
GRANT SELECT ON baseline_core43_shadow_predictions_v1 TO anon,authenticated,service_role;
CREATE TEMP TABLE baseline_core43_shadow_preview_v1 AS SELECT * FROM public.core43_shadow_preview_v1;
GRANT SELECT ON baseline_core43_shadow_preview_v1 TO anon,authenticated,service_role;
CREATE TEMP TABLE baseline_nhl_core43_public_schedule_evidence AS SELECT * FROM public.nhl_core43_public_schedule_evidence;
GRANT SELECT ON baseline_nhl_core43_public_schedule_evidence TO anon,authenticated,service_role;
DO $$ BEGIN IF (SELECT count(*) FROM baseline_core43_shadow_predictions_v1) <> 2 OR (SELECT count(*) FROM baseline_core43_shadow_preview_v1) <> 2 OR (SELECT count(*) FROM baseline_nhl_core43_public_schedule_evidence) <> 1 THEN RAISE EXCEPTION 'invalid baseline'; END IF; END $$;
REVOKE ALL ON public.nhl_core43_shadow_inputs FROM PUBLIC,anon,authenticated;
ALTER TABLE public.nhl_core43_schedule_snapshots ADD COLUMN private_fixture_unused text DEFAULT 'not projected';
ALTER TABLE public.nhl_prediction_archive ADD COLUMN private_fixture_unused text DEFAULT 'not projected';
ALTER TABLE public.nhl_core43_shadow_inputs ADD COLUMN private_fixture_unused text DEFAULT 'not projected';
ALTER TABLE public.nhl_core43_starter_evidence ADD COLUMN private_fixture_unused text DEFAULT 'not projected';
CREATE ROLE core43_view_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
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
CREATE TEMP TABLE baseline_core43_verified_starter_evidence AS SELECT * FROM public.core43_verified_starter_evidence;
GRANT SELECT ON baseline_core43_verified_starter_evidence TO service_role;
CREATE TEMP TABLE baseline_core43_verified_shadow_inputs AS SELECT * FROM public.core43_verified_shadow_inputs;
GRANT SELECT ON baseline_core43_verified_shadow_inputs TO service_role;
ALTER VIEW public.core43_verified_starter_evidence OWNER TO core43_view_reader;
ALTER VIEW public.core43_verified_shadow_inputs OWNER TO core43_view_reader;
ALTER VIEW public.core43_shadow_predictions_v1 OWNER TO core43_view_reader;
ALTER VIEW public.core43_shadow_preview_v1 OWNER TO core43_view_reader;
ALTER VIEW public.nhl_core43_public_schedule_evidence OWNER TO core43_view_reader;
REVOKE CREATE ON SCHEMA public FROM core43_view_reader;
DO $$ BEGIN
IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='core43_view_reader' AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit)) THEN RAISE EXCEPTION 'owner too privileged'; END IF;
IF pg_has_role('anon','core43_view_reader','MEMBER') OR pg_has_role('authenticated','core43_view_reader','MEMBER') OR has_schema_privilege('core43_view_reader','public','CREATE') THEN RAISE EXCEPTION 'owner reachable or schema writable'; END IF;
END $$;
DO $$ BEGIN IF has_table_privilege('core43_view_reader','public.nhl_core43_schedule_snapshots','SELECT') OR EXISTS (SELECT 1 FROM unnest(string_to_array('away_team,game_id,home_team,kickoff_at',',')) col WHERE NOT has_column_privilege('core43_view_reader','public.nhl_core43_schedule_snapshots',col,'SELECT')) OR EXISTS (SELECT 1 FROM unnest(ARRAY['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p WHERE has_table_privilege('core43_view_reader','public.nhl_core43_schedule_snapshots',p)) THEN RAISE EXCEPTION 'owner source privileges nhl_core43_schedule_snapshots'; END IF; IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid='public.nhl_core43_schedule_snapshots'::regclass AND a.attnum>0 AND NOT a.attisdropped AND a.attname NOT IN ('away_team','game_id','home_team','kickoff_at') AND has_column_privilege('core43_view_reader','public.nhl_core43_schedule_snapshots',a.attname,'SELECT')) THEN RAISE EXCEPTION 'extra column grant'; END IF; END $$;
DO $$ BEGIN IF has_table_privilege('core43_view_reader','public.nhl_prediction_archive','SELECT') OR EXISTS (SELECT 1 FROM unnest(string_to_array('away_team,core42_away,core42_home,core42_predicted_at,game_date,game_id,home_team,status',',')) col WHERE NOT has_column_privilege('core43_view_reader','public.nhl_prediction_archive',col,'SELECT')) OR EXISTS (SELECT 1 FROM unnest(ARRAY['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p WHERE has_table_privilege('core43_view_reader','public.nhl_prediction_archive',p)) THEN RAISE EXCEPTION 'owner source privileges nhl_prediction_archive'; END IF; IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid='public.nhl_prediction_archive'::regclass AND a.attnum>0 AND NOT a.attisdropped AND a.attname NOT IN ('away_team','core42_away','core42_home','core42_predicted_at','game_date','game_id','home_team','status') AND has_column_privilege('core43_view_reader','public.nhl_prediction_archive',a.attname,'SELECT')) THEN RAISE EXCEPTION 'extra column grant'; END IF; END $$;
DO $$ BEGIN IF has_table_privilege('core43_view_reader','public.nhl_core43_shadow_inputs','SELECT') OR EXISTS (SELECT 1 FROM unnest(string_to_array('captured_at,game_id,goalie_id,goalie_name,gsax,gsax_fetched_at,prediction_at,readiness,shots_against,side,starter_published_at,starter_status,starter_verified_at,team_code',',')) col WHERE NOT has_column_privilege('core43_view_reader','public.nhl_core43_shadow_inputs',col,'SELECT')) OR EXISTS (SELECT 1 FROM unnest(ARRAY['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p WHERE has_table_privilege('core43_view_reader','public.nhl_core43_shadow_inputs',p)) THEN RAISE EXCEPTION 'owner source privileges nhl_core43_shadow_inputs'; END IF; IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid='public.nhl_core43_shadow_inputs'::regclass AND a.attnum>0 AND NOT a.attisdropped AND a.attname NOT IN ('captured_at','game_id','goalie_id','goalie_name','gsax','gsax_fetched_at','prediction_at','readiness','shots_against','side','starter_published_at','starter_status','starter_verified_at','team_code') AND has_column_privilege('core43_view_reader','public.nhl_core43_shadow_inputs',a.attname,'SELECT')) THEN RAISE EXCEPTION 'extra column grant'; END IF; END $$;
DO $$ BEGIN IF has_table_privilege('core43_view_reader','public.nhl_core43_starter_evidence','SELECT') OR EXISTS (SELECT 1 FROM unnest(string_to_array('article_text,created_at,evidence_status,game_id,goalie_id,id,observed_at,source_name,source_published_at,source_snapshot_at,source_url,team_code,verified_at',',')) col WHERE NOT has_column_privilege('core43_view_reader','public.nhl_core43_starter_evidence',col,'SELECT')) OR EXISTS (SELECT 1 FROM unnest(ARRAY['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p WHERE has_table_privilege('core43_view_reader','public.nhl_core43_starter_evidence',p)) THEN RAISE EXCEPTION 'owner source privileges nhl_core43_starter_evidence'; END IF; IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid='public.nhl_core43_starter_evidence'::regclass AND a.attnum>0 AND NOT a.attisdropped AND a.attname NOT IN ('article_text','created_at','evidence_status','game_id','goalie_id','id','observed_at','source_name','source_published_at','source_snapshot_at','source_url','team_code','verified_at') AND has_column_privilege('core43_view_reader','public.nhl_core43_starter_evidence',a.attname,'SELECT')) THEN RAISE EXCEPTION 'extra column grant'; END IF; END $$;
DO $$ BEGIN IF (SELECT relowner FROM pg_class WHERE oid='public.core43_verified_starter_evidence'::regclass) <> (SELECT oid FROM pg_roles WHERE rolname='core43_view_reader') THEN RAISE EXCEPTION 'wrong owner'; END IF; END $$;
DO $$ BEGIN IF (SELECT relowner FROM pg_class WHERE oid='public.core43_verified_shadow_inputs'::regclass) <> (SELECT oid FROM pg_roles WHERE rolname='core43_view_reader') THEN RAISE EXCEPTION 'wrong owner'; END IF; END $$;
DO $$ BEGIN IF (SELECT relowner FROM pg_class WHERE oid='public.core43_shadow_predictions_v1'::regclass) <> (SELECT oid FROM pg_roles WHERE rolname='core43_view_reader') THEN RAISE EXCEPTION 'wrong owner'; END IF; END $$;
DO $$ BEGIN IF (SELECT relowner FROM pg_class WHERE oid='public.core43_shadow_preview_v1'::regclass) <> (SELECT oid FROM pg_roles WHERE rolname='core43_view_reader') THEN RAISE EXCEPTION 'wrong owner'; END IF; END $$;
DO $$ BEGIN IF (SELECT relowner FROM pg_class WHERE oid='public.nhl_core43_public_schedule_evidence'::regclass) <> (SELECT oid FROM pg_roles WHERE rolname='core43_view_reader') THEN RAISE EXCEPTION 'wrong owner'; END IF; END $$;
SET ROLE anon;
DO $$ BEGIN
IF EXISTS ((SELECT * FROM public.core43_shadow_predictions_v1 EXCEPT ALL SELECT * FROM baseline_core43_shadow_predictions_v1) UNION ALL (SELECT * FROM baseline_core43_shadow_predictions_v1 EXCEPT ALL SELECT * FROM public.core43_shadow_predictions_v1)) THEN RAISE EXCEPTION 'parity anon core43_shadow_predictions_v1'; END IF;
IF EXISTS ((SELECT * FROM public.core43_shadow_preview_v1 EXCEPT ALL SELECT * FROM baseline_core43_shadow_preview_v1) UNION ALL (SELECT * FROM baseline_core43_shadow_preview_v1 EXCEPT ALL SELECT * FROM public.core43_shadow_preview_v1)) THEN RAISE EXCEPTION 'parity anon core43_shadow_preview_v1'; END IF;
IF EXISTS ((SELECT * FROM public.nhl_core43_public_schedule_evidence EXCEPT ALL SELECT * FROM baseline_nhl_core43_public_schedule_evidence) UNION ALL (SELECT * FROM baseline_nhl_core43_public_schedule_evidence EXCEPT ALL SELECT * FROM public.nhl_core43_public_schedule_evidence)) THEN RAISE EXCEPTION 'parity anon nhl_core43_public_schedule_evidence'; END IF;
IF EXISTS (SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','REFERENCES','TRIGGER','TRUNCATE']) p WHERE has_table_privilege(current_user,'public.nhl_core43_shadow_inputs',p)) THEN RAISE EXCEPTION 'unexpected raw grant'; END IF;
BEGIN PERFORM count(*) FROM public.nhl_core43_shadow_inputs; RAISE EXCEPTION 'raw read allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
BEGIN UPDATE public.nhl_core43_shadow_inputs SET gsax=0; RAISE EXCEPTION 'raw update allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET ROLE authenticated;
DO $$ BEGIN
IF EXISTS ((SELECT * FROM public.core43_shadow_predictions_v1 EXCEPT ALL SELECT * FROM baseline_core43_shadow_predictions_v1) UNION ALL (SELECT * FROM baseline_core43_shadow_predictions_v1 EXCEPT ALL SELECT * FROM public.core43_shadow_predictions_v1)) THEN RAISE EXCEPTION 'parity authenticated core43_shadow_predictions_v1'; END IF;
IF EXISTS ((SELECT * FROM public.core43_shadow_preview_v1 EXCEPT ALL SELECT * FROM baseline_core43_shadow_preview_v1) UNION ALL (SELECT * FROM baseline_core43_shadow_preview_v1 EXCEPT ALL SELECT * FROM public.core43_shadow_preview_v1)) THEN RAISE EXCEPTION 'parity authenticated core43_shadow_preview_v1'; END IF;
IF EXISTS ((SELECT * FROM public.nhl_core43_public_schedule_evidence EXCEPT ALL SELECT * FROM baseline_nhl_core43_public_schedule_evidence) UNION ALL (SELECT * FROM baseline_nhl_core43_public_schedule_evidence EXCEPT ALL SELECT * FROM public.nhl_core43_public_schedule_evidence)) THEN RAISE EXCEPTION 'parity authenticated nhl_core43_public_schedule_evidence'; END IF;
IF EXISTS (SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','REFERENCES','TRIGGER','TRUNCATE']) p WHERE has_table_privilege(current_user,'public.nhl_core43_shadow_inputs',p)) THEN RAISE EXCEPTION 'unexpected raw grant'; END IF;
BEGIN PERFORM count(*) FROM public.nhl_core43_shadow_inputs; RAISE EXCEPTION 'raw read allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
BEGIN UPDATE public.nhl_core43_shadow_inputs SET gsax=0; RAISE EXCEPTION 'raw update allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET ROLE service_role;
DO $$ BEGIN
IF EXISTS ((SELECT * FROM public.core43_shadow_predictions_v1 EXCEPT ALL SELECT * FROM baseline_core43_shadow_predictions_v1) UNION ALL (SELECT * FROM baseline_core43_shadow_predictions_v1 EXCEPT ALL SELECT * FROM public.core43_shadow_predictions_v1)) THEN RAISE EXCEPTION 'parity service_role core43_shadow_predictions_v1'; END IF;
IF EXISTS ((SELECT * FROM public.core43_shadow_preview_v1 EXCEPT ALL SELECT * FROM baseline_core43_shadow_preview_v1) UNION ALL (SELECT * FROM baseline_core43_shadow_preview_v1 EXCEPT ALL SELECT * FROM public.core43_shadow_preview_v1)) THEN RAISE EXCEPTION 'parity service_role core43_shadow_preview_v1'; END IF;
IF EXISTS ((SELECT * FROM public.nhl_core43_public_schedule_evidence EXCEPT ALL SELECT * FROM baseline_nhl_core43_public_schedule_evidence) UNION ALL (SELECT * FROM baseline_nhl_core43_public_schedule_evidence EXCEPT ALL SELECT * FROM public.nhl_core43_public_schedule_evidence)) THEN RAISE EXCEPTION 'parity service_role nhl_core43_public_schedule_evidence'; END IF;
END $$;
RESET ROLE;
SET ROLE service_role;
DO $$ BEGIN
IF (SELECT count(*) FROM public.nhl_core43_shadow_inputs) <> 3 THEN RAISE EXCEPTION 'internal read failed'; END IF;
UPDATE public.nhl_core43_shadow_inputs SET gsax=3 WHERE game_id=1 AND side='away';
IF NOT FOUND THEN RAISE EXCEPTION 'internal update failed'; END IF;
INSERT INTO public.nhl_core43_shadow_inputs SELECT * FROM public.nhl_core43_shadow_inputs WHERE game_id=2;
IF NOT FOUND THEN RAISE EXCEPTION 'internal insert failed'; END IF;
DELETE FROM public.nhl_core43_shadow_inputs WHERE game_id=2;
IF NOT FOUND THEN RAISE EXCEPTION 'internal delete failed'; END IF;
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN IF (SELECT away_gsax_per100 FROM public.core43_shadow_predictions_v1 WHERE game_id=1) IS DISTINCT FROM 3::numeric OR (SELECT away_gsax_per100 FROM public.core43_shadow_preview_v1 WHERE game_id=1) IS DISTINCT FROM 3::numeric THEN RAISE EXCEPTION 'live update not visible'; END IF; END $$;
RESET ROLE;
SET ROLE service_role;
DO $$ BEGIN
IF NOT EXISTS (SELECT 1 FROM public.core43_verified_starter_evidence) THEN RAISE EXCEPTION 'internal view empty'; END IF;
IF NOT EXISTS (SELECT 1 FROM public.core43_verified_shadow_inputs) THEN RAISE EXCEPTION 'internal view empty'; END IF;
END $$;
RESET ROLE;
-- Restore fixture source rows before comparing the internal views.
UPDATE public.nhl_core43_shadow_inputs SET gsax=2 WHERE game_id=1 AND side='away';
INSERT INTO public.nhl_core43_shadow_inputs(game_id,side,team_code,goalie_name,goalie_id,prediction_at,captured_at,gsax,shots_against,gsax_fetched_at,starter_status,starter_published_at,starter_verified_at,readiness) VALUES (2,'away','DAL','C',NULL,'2020-11-28 19:00Z','2020-11-28 19:00Z',NULL,10,NULL,NULL,NULL,NULL,'missing');
SET ROLE service_role;
DO $$ BEGIN
IF EXISTS ((SELECT * FROM public.core43_verified_starter_evidence EXCEPT ALL SELECT * FROM baseline_core43_verified_starter_evidence) UNION ALL (SELECT * FROM baseline_core43_verified_starter_evidence EXCEPT ALL SELECT * FROM public.core43_verified_starter_evidence)) THEN RAISE EXCEPTION 'internal parity core43_verified_starter_evidence'; END IF;
IF EXISTS ((SELECT * FROM public.core43_verified_shadow_inputs EXCEPT ALL SELECT * FROM baseline_core43_verified_shadow_inputs) UNION ALL (SELECT * FROM baseline_core43_verified_shadow_inputs EXCEPT ALL SELECT * FROM public.core43_verified_shadow_inputs)) THEN RAISE EXCEPTION 'internal parity core43_verified_shadow_inputs'; END IF;
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
BEGIN PERFORM count(*) FROM public.core43_verified_starter_evidence; RAISE EXCEPTION 'private view exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
BEGIN PERFORM count(*) FROM public.core43_verified_shadow_inputs; RAISE EXCEPTION 'private view exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET ROLE authenticated;
DO $$ BEGIN
BEGIN PERFORM count(*) FROM public.core43_verified_starter_evidence; RAISE EXCEPTION 'private view exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
BEGIN PERFORM count(*) FROM public.core43_verified_shadow_inputs; RAISE EXCEPTION 'private view exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
ROLLBACK;
\echo Restricted live view owner rehearsal passed
