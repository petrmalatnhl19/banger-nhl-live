#!/usr/bin/env bash
set -euo pipefail
# Refuse any destination except the disposable CI service.
[[ "${CORE43_ISOLATED_SQL_TEST:-}" == yes && "${PGHOST:-}" == localhost && "${PGDATABASE:-}" == core43_writer_test ]]
psql -X -v ON_ERROR_STOP=1 -f scripts/sql/test_core43_dual_writer_fixture.sql
# Run the exact checked-in Cron writer, not a rewritten approximation.
sed -n '/^create or replace function public.capture_core43_confirmed_evidence()/,/^end \$\$;/p' \
  supabase/migrations/20261125183454_starter_article_provenance.sql | psql -X -v ON_ERROR_STOP=1
python_insert="insert into public.nhl_core43_starter_evidence select game_id,team_code,article_goalie_id,'confirmed','RotoWire',source_url,article_published_at,now(),article_text,source_snapshot_at,observed_at from public.nhl_core43_rotowire_observations on conflict(game_id,team_code,goalie_id,source_url,source_published_at) do nothing;"
cron_insert='select public.capture_core43_confirmed_evidence();'
for first in python cron; do
  psql -X -v ON_ERROR_STOP=1 -c 'truncate public.nhl_core43_starter_evidence;'
  if [[ "$first" == python ]]; then a="$python_insert"; b="$cron_insert"; else a="$cron_insert"; b="$python_insert"; fi
  # Hold the first transaction open while the other session tries the same unique key.
  psql -X -v ON_ERROR_STOP=1 -c "begin; $a select pg_sleep(2); commit;" &
  pid=$!
  sleep 0.3
  psql -X -v ON_ERROR_STOP=1 -c "$b"
  wait "$pid"
  original=$(psql -X -At -c 'select row_to_json(e) from public.nhl_core43_starter_evidence e')
  [[ $(psql -X -At -c 'select count(*) from public.nhl_core43_starter_evidence') == 1 ]]
  psql -X -v ON_ERROR_STOP=1 -c "$a $b"
  [[ "$original" == "$(psql -X -At -c 'select row_to_json(e) from public.nhl_core43_starter_evidence e')" ]]
  printf 'PASS: %s first, duplicate ignored and original clocks retained\n' "$first"
done
