-- PROPOSAL ONLY: review and validate in disposable PostgreSQL first.
-- Preserve existing view names, columns, privileges and security_invoker.
-- No historical data updates; no new grants.
BEGIN;
CREATE OR REPLACE VIEW public.core43_rotowire_identity_matches WITH (security_invoker = true) AS
SELECT r.game_id,
    r.team_code,
    r.goalie_name,
    r.observed_status,
    r.observed_at,
        CASE
            WHEN i.candidates = 1 THEN i.goalie_id
            ELSE NULL::text
        END AS goalie_id,
        CASE
            WHEN COALESCE(i.candidates, 0::bigint) = 0 THEN 'unmatched'::text
            WHEN i.candidates = 1 THEN 'matched_unique'::text
            ELSE 'ambiguous'::text
        END AS identity_status
   FROM public.nhl_core43_rotowire_observations r
     LEFT JOIN LATERAL ( SELECT min(x.goalie_id) AS goalie_id,
            count(DISTINCT x.goalie_id) AS candidates
           FROM public.nhl_core43_goalie_identity_map x
          WHERE x.team_code = r.team_code AND x.observed_at <= r.observed_at AND x.normalized_name = lower(regexp_replace(TRIM(BOTH FROM r.goalie_name), '\s+'::text, ' '::text, 'g'::text))) i ON true;

CREATE OR REPLACE VIEW public.core43_goalie_experiment_inputs WITH (security_invoker = true) AS
WITH sides AS (
         SELECT m.game_id,
            m.kickoff_at,
            m.core41_predicted_at AS prediction_at,
            'away'::text AS side,
            m.away_team AS team_code
           FROM public.core43_matchup_inputs m
        UNION ALL
         SELECT m.game_id,
            m.kickoff_at,
            m.core41_predicted_at,
            'home'::text AS text,
            m.home_team
           FROM public.core43_matchup_inputs m
        )
 SELECT s.game_id,
    s.side,
    s.team_code,
    s.kickoff_at,
    s.prediction_at,
    o.goalie_name,
    o.observed_status,
    o.observed_at AS starter_observed_at,
    o.source_snapshot_at,
        CASE
            WHEN ids.candidates = 1 THEN ids.goalie_id
            ELSE NULL::text
        END AS goalie_id,
    g.gsax,
    g.shots_against,
    g.fetched_at AS gsax_fetched_at,
        CASE
            WHEN s.prediction_at IS NULL THEN 'missing_prediction_timestamp'::text
            WHEN s.prediction_at >= s.kickoff_at THEN 'prediction_not_pregame'::text
            WHEN o.game_id IS NULL THEN 'no_starter_observed_before_prediction'::text
            WHEN o.observed_status <> 'confirmed'::text THEN 'starter_not_confirmed'::text
            WHEN ids.candidates IS DISTINCT FROM 1 THEN 'goalie_identity_unresolved'::text
            WHEN g.goalie_id IS NULL THEN 'no_historical_gsax_before_prediction'::text
            ELSE 'research_only_observed_confirmed'::text
        END AS readiness
   FROM sides s
     LEFT JOIN LATERAL ( SELECT r.game_id,
            r.goalie_name,
            r.observed_status,
            r.observed_at,
            r.source_snapshot_at
           FROM public.nhl_core43_rotowire_observations r
          WHERE (r.observed_status <> 'confirmed'::text OR (EXISTS ( SELECT
                   FROM public.core43_verified_starter_evidence ve
                     JOIN public.nhl_core43_goalie_identity_map gm ON gm.goalie_id = ve.goalie_id AND gm.team_code = ve.team_code
                  WHERE ve.game_id = r.game_id AND ve.team_code = r.team_code AND lower(btrim(gm.goalie_name)) = lower(btrim(r.goalie_name)) AND ve.source_url = r.source_url AND gm.observed_at <= s.prediction_at AND ve.evidence_status = 'confirmed' AND ve.source_published_at <= ve.verified_at AND ve.verified_at <= s.prediction_at))) AND r.game_id = s.game_id AND r.team_code = s.team_code AND s.prediction_at IS NOT NULL AND r.observed_at <= s.prediction_at AND r.observed_at < s.kickoff_at AND r.source_snapshot_at <= r.observed_at
          ORDER BY r.observed_at DESC
         LIMIT 1) o ON true
     LEFT JOIN LATERAL ( SELECT min(i.goalie_id) AS goalie_id,
            count(DISTINCT i.goalie_id) AS candidates
           FROM public.nhl_core43_goalie_identity_map i
          WHERE i.team_code = s.team_code AND i.observed_at <= s.prediction_at AND i.normalized_name = lower(regexp_replace(TRIM(BOTH FROM o.goalie_name), '\s+'::text, ' '::text, 'g'::text))) ids ON true
     LEFT JOIN LATERAL ( SELECT x.goalie_id,
            x.gsax,
            x.shots_against,
            x.fetched_at
           FROM public.nhl_core43_goalie_snapshots x
          WHERE x.goalie_id = ids.goalie_id AND ids.candidates = 1 AND x.team_code = s.team_code AND x.shots_against >= 30 AND x.fetched_at < s.prediction_at AND x.fetched_at < s.kickoff_at
          ORDER BY x.fetched_at DESC, x.id DESC
         LIMIT 1) g ON true;
COMMIT;
