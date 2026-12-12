-- CORE 4.3 research-only, read-only starter evidence diagnostic.
-- Reports each captured side separately; no mutation, no promotion of projected to confirmed.
-- As-of boundary is the archived prediction timestamp, NOT current time.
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
    AND e.evidence_status='confirmed') has_confirmation,
 EXISTS (SELECT 1 FROM public.nhl_core43_starter_evidence e
  WHERE e.game_id=c.game_id AND e.team_code=c.team_code
    AND e.evidence_status='confirmed'
    AND e.goalie_id IS DISTINCT FROM c.goalie_id) has_identity_mismatch,
 EXISTS (SELECT 1 FROM public.nhl_core43_starter_evidence e
  WHERE e.game_id=c.game_id AND e.team_code=c.team_code
    AND e.evidence_status='confirmed' AND e.goalie_id=c.goalie_id
    AND e.source_published_at IS NOT NULL
    AND e.verified_at IS NOT NULL
    AND e.source_published_at<=c.prediction_at
    AND e.verified_at<=c.prediction_at) valid_asof
 FROM captures c
)
SELECT game_id, side, team_code, goalie_id, goalie_name, prediction_at,
 kickoff_at, readiness,
 CASE WHEN valid_asof THEN 'confirmed_asof'
      WHEN has_identity_mismatch THEN 'identity_mismatch'
      WHEN has_confirmation THEN 'timestamp_or_missing_time'
      ELSE 'awaiting_confirmation' END AS diagnostic_reason
FROM evaluated ORDER BY kickoff_at,game_id,side;
