-- Read-only historical identity audit. No schema or data changes.
-- Observation cutoff measures what was known at observation time.
WITH audit AS (
 SELECT r.game_id,r.team_code,r.observed_at,r.goalie_name,
 (SELECT count(DISTINCT i.goalie_id)
  FROM public.nhl_core43_goalie_identity_map i
  WHERE i.team_code=r.team_code
    AND i.normalized_name=lower(regexp_replace(trim(r.goalie_name),'\s+',' ','g'))) AS all_ids,
 (SELECT count(DISTINCT i.goalie_id)
  FROM public.nhl_core43_goalie_identity_map i
  WHERE i.team_code=r.team_code
    AND i.normalized_name=lower(regexp_replace(trim(r.goalie_name),'\s+',' ','g'))
    AND i.observed_at<=r.observed_at) AS known_ids
 FROM public.nhl_core43_rotowire_observations r
)
SELECT count(*) AS observations,
 count(*) FILTER (WHERE all_ids=1) AS unique_without_cutoff,
 count(*) FILTER (WHERE known_ids=1) AS unique_asof,
 count(*) FILTER (WHERE all_ids=1 AND known_ids=0) AS future_only,
 count(*) FILTER (WHERE all_ids>1 AND known_ids=1) AS later_ambiguity,
 count(*) FILTER (WHERE all_ids<>known_ids) AS changed_candidate_counts
FROM audit;

-- Separate experiment cutoff; this is only the currently exposed view population.
WITH audit AS (
 SELECT v.game_id,v.side,v.prediction_at,v.goalie_id,
 (SELECT count(DISTINCT i.goalie_id)
  FROM public.nhl_core43_goalie_identity_map i
  WHERE i.team_code=v.team_code
    AND i.normalized_name=lower(regexp_replace(trim(v.goalie_name),'\s+',' ','g'))
    AND i.observed_at<=v.prediction_at) AS known_ids
 FROM public.core43_goalie_experiment_inputs v
 WHERE v.starter_observed_at IS NOT NULL AND v.prediction_at IS NOT NULL
)
SELECT count(*) AS observed_experiment_sides,
 count(*) FILTER (WHERE goalie_id IS NOT NULL AND known_ids=0) AS future_only,
 count(*) FILTER (WHERE goalie_id IS NOT NULL AND known_ids>1) AS ambiguous_asof,
 count(*) FILTER (WHERE known_ids=1) AS unique_asof
FROM audit;
