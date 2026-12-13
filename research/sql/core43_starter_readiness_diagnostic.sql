-- CORE 4.3 research-only starter evidence diagnostic (read-only).
-- Classify only evidence published AND verified by the archived prediction time.
-- Late evidence is reported separately; never retroactively changes as-of readiness.
WITH games AS (
 SELECT DISTINCT ON (game_id) game_id, kickoff_at
 FROM public.nhl_core43_schedule_snapshots
 ORDER BY game_id, fetched_at DESC
), captures AS (
 SELECT i.*, g.kickoff_at
 FROM public.nhl_core43_shadow_inputs i
 JOIN games g USING (game_id)
 WHERE g.kickoff_at > now() AND g.kickoff_at < now() + interval '24 hours'
), evaluated AS (
 SELECT c.*,
 EXISTS (SELECT 1 FROM public.nhl_core43_starter_evidence e
  WHERE e.game_id=c.game_id AND e.team_code=c.team_code
    AND e.evidence_status='confirmed'
    AND e.source_published_at IS NOT NULL AND e.verified_at IS NOT NULL
    AND e.source_published_at<=c.prediction_at AND e.verified_at<=c.prediction_at
    AND e.goalie_id=c.goalie_id) valid_asof,
 EXISTS (SELECT 1 FROM public.nhl_core43_starter_evidence e
  WHERE e.game_id=c.game_id AND e.team_code=c.team_code
    AND e.evidence_status='confirmed'
    AND e.source_published_at IS NOT NULL AND e.verified_at IS NOT NULL
    AND e.source_published_at<=c.prediction_at AND e.verified_at<=c.prediction_at
    AND e.goalie_id IS DISTINCT FROM c.goalie_id) mismatch_asof,
 EXISTS (SELECT 1 FROM public.nhl_core43_starter_evidence e
  WHERE e.game_id=c.game_id AND e.team_code=c.team_code
    AND e.evidence_status='confirmed'
    AND (e.source_published_at IS NULL OR e.verified_at IS NULL)) missing_evidence_time,
 EXISTS (SELECT 1 FROM public.nhl_core43_starter_evidence e
  WHERE e.game_id=c.game_id AND e.team_code=c.team_code
    AND e.evidence_status='confirmed'
    AND e.source_published_at IS NOT NULL AND e.verified_at IS NOT NULL
    AND (e.source_published_at>c.prediction_at OR e.verified_at>c.prediction_at)) late_confirmation
 FROM captures c
)
SELECT game_id, side, team_code, goalie_id, goalie_name, prediction_at,
 kickoff_at, readiness,
 CASE WHEN valid_asof AND mismatch_asof THEN 'conflicting_asof_evidence'
      WHEN mismatch_asof THEN 'identity_mismatch'
      WHEN valid_asof THEN 'confirmed_asof'
      WHEN missing_evidence_time THEN 'timestamp_or_missing_time'
      WHEN late_confirmation THEN 'confirmation_after_prediction'
      ELSE 'awaiting_confirmation' END AS diagnostic_reason
FROM evaluated ORDER BY kickoff_at,game_id,side;
