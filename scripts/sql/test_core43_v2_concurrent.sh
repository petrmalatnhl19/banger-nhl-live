#!/usr/bin/env bash
set -euo pipefail
# Disposable CI database only.
test "${CORE43_ISOLATED_SQL_TEST:-}" = "yes"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
insert="INSERT INTO public.nhl_core43_shadow_capture_archive(game_id,model_version,predicted_at,frozen_at,kickoff_at,capture_sha256,source_archive_id,payload) SELECT 'race-test','m',clock_timestamp()-interval '1 second',clock_timestamp(),clock_timestamp()+interval '60 minutes',repeat('a',64),'test','{\"serializationVersion\":\"rfc8785-v2\"}'::jsonb;"
# Use a session-level advisory lock as a readiness signal after the first insert.
psql -X -v ON_ERROR_STOP=1 -c "BEGIN; $insert SELECT pg_advisory_lock(430043); SELECT pg_sleep(5); COMMIT;" >"$tmp/first" 2>&1 &
first=$!
ready=false
for i in $(seq 1 40); do
 if [[ $(psql -X -At -c "SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype='advisory' AND objid=430043 AND granted)") == t ]]; then ready=true; break; fi
 sleep 0.1
done
if [[ "$ready" != true ]]; then wait "$first" || true; cat "$tmp/first"; exit 1; fi
set +e
psql -X -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -c "$insert" >"$tmp/second" 2>&1
second=$?
set -e
wait "$first"
cat "$tmp/first" "$tmp/second"
test "$second" -ne 0
grep -q '23505' "$tmp/second"
grep -q 'core43_shadow_archive_one_v2_per_game_model' "$tmp/second"
test "$(psql -X -At -c "SELECT count(*) FROM public.nhl_core43_shadow_capture_archive WHERE game_id='race-test'")" = 1
echo "PASS: concurrent V2 insert rejected by partial unique index"
