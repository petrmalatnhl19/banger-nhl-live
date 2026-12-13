-- Self-contained, read-only regression fixtures for as-of starter classification.
-- Expected: zero rows. Execute in PostgreSQL (no Supabase tables required).
WITH captures(case_id, goalie_id, prediction_at, expected) AS (
 VALUES
 ('late', 1, timestamp '2026-12-12 12:00', 'confirmation_after_prediction'),
 ('match', 1, timestamp '2026-12-12 12:00', 'confirmed_asof'),
 ('mismatch', 1, timestamp '2026-12-12 12:00', 'identity_mismatch'),
 ('missing_time', 1, timestamp '2026-12-12 12:00', 'timestamp_or_missing_time'),
 ('conflict', 1, timestamp '2026-12-12 12:00', 'conflicting_asof_evidence'),
 ('projected', 1, timestamp '2026-12-12 12:00', 'awaiting_confirmation')
), evidence(case_id, goalie_id, status, published, verified) AS (
 VALUES
 ('late', 2, 'confirmed', timestamp '2026-12-12 12:01', timestamp '2026-12-12 12:02'),
 ('match', 1, 'confirmed', timestamp '2026-12-12 11:00', timestamp '2026-12-12 11:05'),
 ('mismatch', 2, 'confirmed', timestamp '2026-12-12 11:00', timestamp '2026-12-12 11:05'),
 ('missing_time', 1, 'confirmed', NULL::timestamp, timestamp '2026-12-12 11:05'),
 ('conflict', 1, 'confirmed', timestamp '2026-12-12 11:00', timestamp '2026-12-12 11:05'),
 ('conflict', 2, 'confirmed', timestamp '2026-12-12 11:00', timestamp '2026-12-12 11:05'),
 ('projected', 1, 'projected', timestamp '2026-12-12 11:00', timestamp '2026-12-12 11:05')
), flags AS (
 SELECT c.*,
 EXISTS (SELECT 1 FROM evidence e WHERE e.case_id=c.case_id AND e.status='confirmed'
 AND e.goalie_id=c.goalie_id AND e.published<=c.prediction_at AND e.verified<=c.prediction_at) AS valid_asof,
 EXISTS (SELECT 1 FROM evidence e WHERE e.case_id=c.case_id AND e.status='confirmed'
 AND e.goalie_id IS DISTINCT FROM c.goalie_id AND e.published<=c.prediction_at AND e.verified<=c.prediction_at) AS mismatch_asof,
 EXISTS (SELECT 1 FROM evidence e WHERE e.case_id=c.case_id AND e.status='confirmed'
 AND (e.published IS NULL OR e.verified IS NULL)) AS missing_evidence_time,
 EXISTS (SELECT 1 FROM evidence e WHERE e.case_id=c.case_id AND e.status='confirmed'
 AND e.published IS NOT NULL AND e.verified IS NOT NULL
 AND (e.published>c.prediction_at OR e.verified>c.prediction_at)) AS late_confirmation
 FROM captures c
), classified AS (
 SELECT case_id, expected,
 CASE WHEN valid_asof AND mismatch_asof THEN 'conflicting_asof_evidence'
 WHEN mismatch_asof THEN 'identity_mismatch'
 WHEN valid_asof THEN 'confirmed_asof'
 WHEN missing_evidence_time THEN 'timestamp_or_missing_time'
 WHEN late_confirmation THEN 'confirmation_after_prediction'
 ELSE 'awaiting_confirmation' END AS actual
 FROM flags
)
SELECT * FROM classified WHERE actual IS DISTINCT FROM expected;
