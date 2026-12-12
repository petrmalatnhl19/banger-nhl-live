-- Execute through psql with psql variable game_id and existing read-only credentials.
begin read only;
with target as (
  select game_id, home_team, away_team,
         xg4_home, xg4_away, xg4_predicted_at,
         goalie32_home, goalie32_away, goalie32_predicted_at, goalie32_factors,
         special33_home, special33_away, special33_predicted_at,
         advanced_home, advanced_away, advanced_predicted_at
  from nhl_prediction_archive
  where game_id = :'game_id'::bigint and status = 'pending'
), teams as (
  select home_team as team from target union select away_team from target
)
select jsonb_build_object(
  'database_observed_at', statement_timestamp(),
  'target_game_id', :'game_id'::bigint,
  'core41_components', (select to_jsonb(t) from target t),
  'schedules', coalesce((select jsonb_agg(to_jsonb(s)) from nhl_core43_schedule_snapshots s
                         where s.game_id = :'game_id'::bigint
                           and s.source = 'official_nhl_schedule'), '[]'),
  'observations', coalesce((select jsonb_agg(to_jsonb(o)) from nhl_core43_rotowire_observations o
                           where o.game_id = :'game_id'::bigint), '[]'),
  'starters', coalesce((select jsonb_agg(to_jsonb(e)) from nhl_core43_starter_evidence e
                       where e.game_id = :'game_id'::bigint), '[]'),
  'shadow_inputs', coalesce((select jsonb_agg(to_jsonb(h)) from nhl_core43_shadow_inputs h
                             where h.game_id = :'game_id'::bigint), '[]'),
  'identities', coalesce((select jsonb_agg(to_jsonb(i)) from nhl_core43_goalie_identity_map i
                          where i.team_code in (select team from teams)
                              and i.observed_at >= now() - interval '72 hours'), '[]'),
  'goalies', coalesce((select jsonb_agg(to_jsonb(g)) from nhl_core43_goalie_snapshots g
                       where g.team_code in (select team from teams)
                         and g.fetched_at >= now() - interval '48 hours'), '[]')) as pilot_export;
commit;
