\set ON_ERROR_STOP on
-- Run only against the dedicated disposable CI database.
DO $$ BEGIN
 IF current_database() <> 'core43_identity_test' OR current_user <> 'postgres' THEN
  RAISE EXCEPTION 'isolated database required';
 END IF;
END $$;
CREATE TABLE public.nhl_core43_rotowire_observations (
 game_id bigint, team_code text, goalie_name text, observed_status text,
 observed_at timestamptz, source_snapshot_at timestamptz, source_url text
);
CREATE TABLE public.nhl_core43_goalie_identity_map (
 goalie_id text, team_code text, goalie_name text, normalized_name text, observed_at timestamptz
);
CREATE TABLE public.core43_matchup_inputs (
 game_id bigint, away_team text, home_team text, kickoff_at timestamptz, core41_predicted_at timestamptz
);
CREATE TABLE public.core43_verified_starter_evidence (
 game_id bigint, team_code text, goalie_id text, evidence_status text,
 source_url text, source_published_at timestamptz, verified_at timestamptz
);
CREATE TABLE public.nhl_core43_goalie_snapshots (
 id bigint, goalie_id text, team_code text, gsax numeric, shots_against integer, fetched_at timestamptz
);
INSERT INTO public.core43_matchup_inputs
 SELECT i,'DAL','NJD','2026-12-17 20:00Z','2026-12-17 14:00Z' FROM generate_series(1,5) i;
INSERT INTO public.nhl_core43_rotowire_observations VALUES
 (1,'DAL','Future Goalie','projected','2026-12-17 12:00Z','2026-12-17 11:00Z','https://fixture/1'),
 (2,'DAL','Stable Goalie','projected','2026-12-17 12:00Z','2026-12-17 11:00Z','https://fixture/2'),
 (3,'DAL','Verified Goalie','confirmed','2026-12-17 12:00Z','2026-12-17 11:00Z','https://fixture/3'),
 (4,'DAL','Invalid Evidence','confirmed','2026-12-17 12:00Z','2026-12-17 11:00Z','https://fixture/4'),
 (5,'DAL','Between Times','confirmed','2026-12-17 12:00Z','2026-12-17 11:00Z','https://fixture/5');
INSERT INTO public.nhl_core43_goalie_identity_map VALUES
 ('101','DAL','Future Goalie','future goalie','2026-12-17 15:00Z'),
 ('102','DAL','Stable Goalie','stable goalie','2026-12-17 10:00Z'),
 ('999','DAL','Stable Goalie','stable goalie','2026-12-17 15:00Z'),
 ('103','DAL','Verified Goalie','verified goalie','2026-12-17 10:00Z'),
 ('104','DAL','Invalid Evidence','invalid evidence','2026-12-17 10:00Z'),
 ('105','DAL','Between Times','between times','2026-12-17 13:00Z');
INSERT INTO public.core43_verified_starter_evidence VALUES
 (3,'DAL','103','confirmed','https://fixture/3','2026-12-17 11:00Z','2026-12-17 12:00Z'),
 (4,'DAL','104','confirmed','https://fixture/4','2026-12-17 13:00Z','2026-12-17 12:00Z'),
 (5,'DAL','105','confirmed','https://fixture/5','2026-12-17 11:00Z','2026-12-17 13:30Z');
INSERT INTO public.nhl_core43_goalie_snapshots VALUES
 (1,'103','DAL',2,100,'2026-12-17 10:00Z'),
 (2,'105','DAL',3,100,'2026-12-17 10:00Z');
\ir ../../diagnostics/core43-identity-temporal-rollback-proposal.sql
CREATE TABLE public.nhl_core43_schedule_snapshots (
 game_id bigint, away_team text, home_team text, kickoff_at timestamptz, fetched_at timestamptz
);
INSERT INTO public.nhl_core43_schedule_snapshots
 SELECT game_id,away_team,home_team,kickoff_at,'2026-12-17 09:00Z'::timestamptz FROM public.core43_matchup_inputs;
-- Actual dependent view definition captured from production for compatibility testing.
CREATE VIEW public.core43_rotowire_pregame_gsax WITH (security_invoker=true) AS
WITH schedule AS (
         SELECT DISTINCT ON (nhl_core43_schedule_snapshots.game_id) nhl_core43_schedule_snapshots.game_id,
            nhl_core43_schedule_snapshots.away_team,
            nhl_core43_schedule_snapshots.home_team,
            nhl_core43_schedule_snapshots.kickoff_at
           FROM public.nhl_core43_schedule_snapshots
          ORDER BY nhl_core43_schedule_snapshots.game_id, nhl_core43_schedule_snapshots.fetched_at DESC
        ), latest_observation AS (
         SELECT DISTINCT ON (r.game_id, r.team_code) r.game_id,
            r.team_code,
            r.goalie_name,
            r.observed_status,
            r.observed_at,
            r.goalie_id,
            r.identity_status
           FROM public.core43_rotowire_identity_matches r
             JOIN schedule s_1 ON s_1.game_id = r.game_id
          WHERE r.observed_at < s_1.kickoff_at AND (r.team_code = s_1.away_team OR r.team_code = s_1.home_team)
          ORDER BY r.game_id, r.team_code, r.observed_at DESC
        )
 SELECT o.game_id,
    o.team_code,
    o.goalie_name,
    o.observed_status,
    o.observed_at,
    o.identity_status,
    o.goalie_id,
    s.kickoff_at,
    g.gsax,
    g.shots_against,
    g.fetched_at AS gsax_observed_at,
        CASE
            WHEN o.identity_status <> 'matched_unique'::text THEN 'identity_unmatched'::text
            WHEN o.observed_status <> 'confirmed'::text THEN 'starter_projected'::text
            WHEN g.goalie_id IS NULL THEN 'pregame_gsax_missing'::text
            ELSE 'observed_confirmed_with_pregame_gsax_unverified_source_publication'::text
        END AS readiness
   FROM latest_observation o
     JOIN schedule s ON s.game_id = o.game_id
     LEFT JOIN LATERAL ( SELECT x.goalie_id,
            x.gsax,
            x.shots_against,
            x.fetched_at
           FROM public.nhl_core43_goalie_snapshots x
          WHERE x.goalie_id = o.goalie_id AND x.team_code = o.team_code AND x.shots_against >= 30 AND x.fetched_at < o.observed_at AND x.fetched_at < s.kickoff_at
          ORDER BY x.fetched_at DESC, x.id DESC
         LIMIT 1) g ON true;
CREATE ROLE identity_fixture_reader NOLOGIN;
CREATE ROLE identity_fixture_denied NOLOGIN;
REVOKE ALL ON public.core43_rotowire_identity_matches,public.core43_goalie_experiment_inputs FROM PUBLIC;
GRANT SELECT ON public.core43_rotowire_identity_matches,public.core43_goalie_experiment_inputs TO identity_fixture_reader;
CREATE VIEW public.identity_fixture_dependent WITH (security_invoker=true) AS
 SELECT game_id,goalie_id FROM public.core43_rotowire_identity_matches;
CREATE TEMP TABLE original_contract AS
 SELECT c.relname,c.relacl,c.reloptions,a.attnum,a.attname,a.atttypid,a.atttypmod
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_attribute a ON a.attrelid=c.oid
 WHERE n.nspname='public' AND c.relname IN ('core43_rotowire_identity_matches','core43_goalie_experiment_inputs')
 AND a.attnum>0 AND NOT a.attisdropped;
DO $$ BEGIN
 IF (SELECT goalie_id FROM public.core43_rotowire_identity_matches WHERE game_id=1) IS DISTINCT FROM '101' THEN
  RAISE EXCEPTION 'baseline fixture did not reproduce leakage';
 END IF;
END $$;
\ir ../../diagnostics/core43-identity-temporal-fix-proposal.sql
DO $$ BEGIN
 IF (SELECT identity_status FROM public.core43_rotowire_identity_matches WHERE game_id=1) IS DISTINCT FROM 'unmatched'
 OR (SELECT goalie_id FROM public.core43_rotowire_identity_matches WHERE game_id=2) IS DISTINCT FROM '102'
 OR (SELECT identity_status FROM public.core43_rotowire_identity_matches WHERE game_id=5) IS DISTINCT FROM 'unmatched' THEN
  RAISE EXCEPTION 'observation time cutoff failed';
 END IF;
 IF (SELECT goalie_id FROM public.core43_goalie_experiment_inputs WHERE game_id=1 AND side='away') IS NOT NULL
 OR (SELECT goalie_id FROM public.core43_goalie_experiment_inputs WHERE game_id=2 AND side='away') IS DISTINCT FROM '102'
 OR (SELECT readiness FROM public.core43_goalie_experiment_inputs WHERE game_id=3 AND side='away') IS DISTINCT FROM 'research_only_observed_confirmed'
 OR (SELECT readiness FROM public.core43_goalie_experiment_inputs WHERE game_id=4 AND side='away') IS DISTINCT FROM 'no_starter_observed_before_prediction'
 OR (SELECT readiness FROM public.core43_goalie_experiment_inputs WHERE game_id=5 AND side='away') IS DISTINCT FROM 'research_only_observed_confirmed' THEN
  RAISE EXCEPTION 'prediction cutoff or evidence provenance failed';
 END IF;
 IF NOT has_table_privilege('identity_fixture_reader','public.core43_rotowire_identity_matches','SELECT')
 OR has_table_privilege('identity_fixture_denied','public.core43_rotowire_identity_matches','SELECT')
 OR has_table_privilege('identity_fixture_denied','public.core43_goalie_experiment_inputs','SELECT') THEN
  RAISE EXCEPTION 'view ACL changed';
 END IF;
 IF EXISTS (
 SELECT * FROM original_contract
 EXCEPT
 SELECT c.relname,c.relacl,c.reloptions,a.attnum,a.attname,a.atttypid,a.atttypmod
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_attribute a ON a.attrelid=c.oid
 WHERE n.nspname='public' AND c.relname IN ('core43_rotowire_identity_matches','core43_goalie_experiment_inputs')
 AND a.attnum>0 AND NOT a.attisdropped
 ) THEN RAISE EXCEPTION 'view contract changed'; END IF;
 IF (SELECT count(*) FROM public.identity_fixture_dependent) <> 5 THEN
  RAISE EXCEPTION 'dependent view broken';
 END IF;
 IF (SELECT count(*) FROM public.core43_rotowire_pregame_gsax) <> 5
 OR (SELECT readiness FROM public.core43_rotowire_pregame_gsax WHERE game_id=1) IS DISTINCT FROM 'identity_unmatched'
 OR (SELECT readiness FROM public.core43_rotowire_pregame_gsax WHERE game_id=2) IS DISTINCT FROM 'starter_projected'
 OR (SELECT gsax FROM public.core43_rotowire_pregame_gsax WHERE game_id=3) IS DISTINCT FROM 2::numeric THEN
  RAISE EXCEPTION 'actual pregame GSAx dependent view failed';
 END IF;
END $$;
SET ROLE identity_fixture_reader;
DO $$ BEGIN
 BEGIN
  PERFORM * FROM public.core43_rotowire_identity_matches;
  RAISE EXCEPTION 'invoker unexpectedly bypassed base table privileges';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
RESET ROLE;
\ir ../../diagnostics/core43-identity-temporal-rollback-proposal.sql
DO $$ BEGIN
 IF (SELECT goalie_id FROM public.core43_rotowire_identity_matches WHERE game_id=1) IS DISTINCT FROM '101'
 OR (SELECT identity_status FROM public.core43_rotowire_identity_matches WHERE game_id=2) IS DISTINCT FROM 'ambiguous'
 OR (SELECT count(*) FROM public.core43_rotowire_pregame_gsax) <> 5
 OR (SELECT goalie_id FROM public.core43_rotowire_pregame_gsax WHERE game_id=1) IS DISTINCT FROM '101'
 OR (SELECT count(*) FROM public.identity_fixture_dependent) <> 5 THEN
  RAISE EXCEPTION 'rollback failed';
 END IF;
END $$;
\echo CORE43 temporal identity view regression PASS
