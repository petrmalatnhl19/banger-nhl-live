\set ON_ERROR_STOP on
-- Manual rehearsal only. Never run against production.
-- Requires disposable PostgreSQL with pg_cron and committed projection fixture.
BEGIN;
DO $guard$
BEGIN
 IF current_database() <> 'core43_cron_rehearsal' THEN
  RAISE EXCEPTION 'disposable rehearsal database required';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname='pg_cron') THEN
  RAISE EXCEPTION 'pg_cron required';
 END IF;
 IF to_regprocedure('publication.run_scheduled_refresh()') IS NULL THEN
  RAISE EXCEPTION 'projection fixture required';
 END IF;
 IF EXISTS (SELECT 1 FROM cron.job WHERE jobname='core43-projection-refresh-rehearsal') THEN
  RAISE EXCEPTION 'unexpected existing job';
 END IF;
END $guard$;
-- Register and disable in the same transaction: never visible as active.
SELECT cron.schedule('core43-projection-refresh-rehearsal','* * * * *','CALL publication.run_scheduled_refresh()') AS job_id \gset
SELECT cron.alter_job(:job_id,active := false);
DO $check$
BEGIN
 IF (SELECT count(*) FROM cron.job WHERE jobname='core43-projection-refresh-rehearsal' AND schedule='* * * * *' AND command='CALL publication.run_scheduled_refresh()' AND NOT active AND username=current_user AND database=current_database()) <> 1 THEN
  RAISE EXCEPTION 'registration mismatch';
 END IF;
END $check$;
SELECT cron.unschedule(:job_id);
DO $check$
BEGIN
 IF EXISTS (SELECT 1 FROM cron.job WHERE jobname='core43-projection-refresh-rehearsal') THEN
  RAISE EXCEPTION 'unschedule failed';
 END IF;
END $check$;
ROLLBACK;
-- A real background execution and least-privilege login identity must be
-- validated separately before any production registration is proposed.
