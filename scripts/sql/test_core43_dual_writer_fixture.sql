-- Disposable contract fixture, not a production schema or migration.
\set ON_ERROR_STOP on
create table public.nhl_core43_starter_evidence (
 game_id bigint not null, team_code text not null, goalie_id text not null,
 evidence_status text not null, source_name text not null, source_url text not null,
 source_published_at timestamptz not null, verified_at timestamptz not null,
 article_text text, source_snapshot_at timestamptz, observed_at timestamptz,
 unique(game_id,team_code,goalie_id,source_url,source_published_at)
);
create table public.nhl_core43_rotowire_observations (
 game_id bigint, team_code text, goalie_name text, article_goalie_id text,
 source_url text, article_published_at timestamptz, article_text text,
 source_snapshot_at timestamptz, observed_at timestamptz, observed_status text
);
create table public.nhl_core43_goalie_identity_map(team_code text, goalie_name text, goalie_id text);
create table public.nhl_core43_schedule_snapshots(game_id bigint, away_team text, home_team text, kickoff_at timestamptz);
insert into public.nhl_core43_schedule_snapshots values (1,'DAL','NJD',now()+interval '1 hour');
insert into public.nhl_core43_goalie_identity_map values ('DAL','Example','123');
insert into public.nhl_core43_rotowire_observations values
 (1,'DAL','Example','123','https://www.rotowire.com/hockey/headlines/example-123',
 now()-interval '10 minutes','Example confirmation',now()-interval '5 minutes',now()-interval '4 minutes','confirmed');
