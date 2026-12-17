import { ACTIVE, REPO, REQUIRED_CHECKS, validSHA } from './policy.mjs';

const workflow = 'lineups.yml';
const branch = 'automation/refresh-nhl-lineups';
const runPath = '/actions/workflows/' + workflow + '/runs?branch=main&per_page=1';
const prPath = '/pulls?head=' + encodeURIComponent(REPO.split('/')[0] + ':' + branch);
const minute = 60_000;
const publicationTimeout = 25 * minute;
const feeds = ['lineups', 'starters', 'goalieCheck'];
const terminalFailures = new Set(['failure', 'cancelled', 'timed_out', 'action_required',
  'neutral', 'skipped', 'stale', 'startup_failure']);
const positive = value => Number.isSafeInteger(value) && value > 0;
const blocked = reason => ({ status: 'blocked', reason });

export function lineupDispatchRequest() {
  return {
    path: '/actions/workflows/' + workflow + '/dispatches',
    body: { ref: 'main', inputs: { cloudflare: true } },
  };
}

function seenFeedTimes(observation, now) {
  const values = feeds.map(key => Date.parse(observation?.feeds?.[key]?.timestamp));
  if (values.some(value => !Number.isFinite(value) || value > now)) return null;
  return values;
}

function exactRun(run, pending, actorId, now) {
  const created = Date.parse(run?.created_at);
  return run?.id === pending.runId && run.repository?.full_name === REPO &&
    run.head_repository?.full_name === REPO && run.event === 'workflow_dispatch' &&
    run.head_branch === 'main' && run.actor?.id === actorId && run.triggering_actor?.id === actorId &&
    run.run_attempt === 1 &&
    ['', '@main', '@refs/heads/main'].some(suffix => run.path === '.github/workflows/' + workflow + suffix) &&
    Number.isFinite(created) && created >= pending.requestedAt - minute && created <= now + minute;
}

function ownPR(pr) {
  return positive(pr?.number) && pr.head?.ref === branch && pr.head?.repo?.full_name === REPO &&
    pr.base?.ref === 'main' && pr.base?.repo?.full_name === REPO;
}

function isRecoveryPR(pr, recovery) {
  return ownPR(pr) && pr.number === recovery.pr && pr.head.sha === recovery.head &&
    pr.state === 'open' && pr.draft === false &&
    typeof pr.body === 'string' && pr.body.split(/\r?\n/).includes(recovery.marker);
}

async function currentWork(read, recovery) {
  const activity = await Promise.all(ACTIVE.map(status => read(runPath + '&status=' + status)));
  for (const result of activity) {
    if (!Number.isSafeInteger(result?.total_count) || result.total_count < 0 ||
        !Array.isArray(result.workflow_runs) || result.workflow_runs.length !== Math.min(result.total_count, 1)) {
      return 'unknown_run_activity';
    }
  }
  if (activity.some(result => result.total_count > 0)) return 'lineup_run_active';
  const prs = await read(prPath + '&state=open&per_page=2');
  if (!Array.isArray(prs) || prs.some(pr => !ownPR(pr) || pr.state !== 'open')) return 'unknown_lineup_pr';
  if (!recovery) return prs.length ? 'lineup_pr_open' : null;
  if (prs.length !== 1 || !isRecoveryPR(prs[0], recovery)) return 'lineup_recovery_pr_changed';
  const checks = await read('/commits/' + recovery.head + '/check-runs?per_page=100');
  if (!Array.isArray(checks?.check_runs) || checks.total_count !== checks.check_runs.length ||
      checks.check_runs.some(check => check.status !== 'completed' ||
        !['success', 'neutral', 'skipped'].includes(check.conclusion)) ||
      REQUIRED_CHECKS.some(name => !checks.check_runs.some(check =>
        check.name === name && check.conclusion === 'success' && check.app?.slug === 'github-actions'))) {
    return 'lineup_recovery_checks_unverified';
  }
  const exact = await read('/pulls/' + recovery.pr);
  return isRecoveryPR(exact, recovery) && exact.mergeable_state === 'behind'
    ? null : 'lineup_recovery_pr_changed';
}

// An automated PR can be updated by a later import, replacing its source marker.
// Release only after independently proving a newer successful publication. An
// absent marker, a timeout or a successful workflow alone is never sufficient.
function sourceRunId(pr) {
  const markers = typeof pr?.body === 'string'
    ? pr.body.split(/\r?\n/).filter(line => line.startsWith('Source workflow run:')) : [];
  if (markers.length !== 1 || !/^Source workflow run: [1-9]\d*$/.test(markers[0])) return null;
  const id = Number(markers[0].slice('Source workflow run: '.length));
  return positive(id) ? id : null;
}

async function reconcileSuperseded({ pending, observation, now, clock, read, save, prs }) {
  const waiting = { status: 'publication_delayed', runId: pending.runId };
  const times = seenFeedTimes(observation, now);
  const checkedAt = Date.parse(observation?.checkedAt);
  if (!times || !['current','refresh_due','stale'].includes(observation?.state) ||
      !Number.isFinite(checkedAt) || checkedAt > now || now - checkedAt > minute ||
      !Array.isArray(pending.before) || pending.before.length !== feeds.length ||
      !pending.before.every(t => Number.isSafeInteger(t) && t <= pending.requestedAt) ||
      times.some((stamp, i) => stamp <= pending.before[i] || stamp < pending.requestedAt)) return waiting;

  // Newest closed candidate only; bounded history is not proof of absence.
  // Never authorize release on an unknown, foreign or still-open PR.
  const newer = prs.filter(pr => pr.state === 'closed' && positive(sourceRunId(pr)) &&
    sourceRunId(pr) !== pending.runId).sort((a,b) => b.number-a.number)[0];
  if (!newer) return waiting;
  const id = sourceRunId(newer);
  if (prs.filter(pr => sourceRunId(pr) === id).length !== 1) return blocked('ambiguous_lineup_replacement');
  const details = await read('/pulls/' + newer.number);
  const mergedAt = Date.parse(details?.merged_at);
  if (!ownPR(details) || details.number !== newer.number || details.state !== 'closed' ||
      details.merged !== true || sourceRunId(details) !== id || !validSHA(details.merge_commit_sha) ||
      !Number.isFinite(mergedAt) || mergedAt < pending.requestedAt || mergedAt > now) return waiting;
  const run = await read('/actions/runs/' + id);
  const created = Date.parse(run?.created_at), updated = Date.parse(run?.updated_at);
  if (run?.id !== id || run.repository?.full_name !== REPO || run.head_repository?.full_name !== REPO ||
      run.head_branch !== 'main' || !['workflow_dispatch','schedule','push'].includes(run.event) ||
      !['', '@main', '@refs/heads/main'].some(s => run.path === '.github/workflows/' + workflow + s) ||
      run.status !== 'completed' || run.conclusion !== 'success' ||
      !Number.isFinite(created) || !Number.isFinite(updated) ||
      created <= pending.requestedAt || created > mergedAt || updated < created || updated > now ||
      times.some(stamp => stamp < created)) return waiting;
  const busy = await currentWork(read);
  if (busy) return blocked(busy);
  const closedAt = clock();
  if (!Number.isSafeInteger(closedAt) || closedAt < now || closedAt - checkedAt > minute)
    return blocked('lineup_observation_expired');
  // Explicitly classify supersession, not successful publication of the old run.
  // Preserve evidence; no new dispatch on this tick.
  await save({ pending: null, closedAt, lastSupersession: {
    runId: pending.runId, replacementRunId: id, pr: details.number,
    mergeSha: details.merge_commit_sha, observedAt: checkedAt
  } });
  return { status: 'superseded_by_verified_publication', runId: pending.runId,
    replacementRunId: id, pr: details.number };
}

async function reconcile({ pending, observation, now, clock, read, save, actorId }) {
  if (!positive(pending.runId)) return { status: 'uncertain', reason: 'dispatch_not_acknowledged' };
  const id = pending.runId;
  const run = await read('/actions/runs/' + id);
  if (!exactRun(run, pending, actorId, now)) return blocked('lineup_run_identity_mismatch');
  if (run.status !== 'completed') return { status: 'running', runId: id };
  if (terminalFailures.has(run.conclusion)) {
    await save({ pending: null, closedAt: clock() });
    return { status: 'execution_failed', runId: id, conclusion: run.conclusion };
  }
  if (run.conclusion !== 'success') return blocked('unknown_lineup_conclusion');

  const prs = await read(prPath + '&state=all&sort=updated&direction=desc&per_page=10');
  if (!Array.isArray(prs) || prs.some(pr => !ownPR(pr))) return blocked('unknown_lineup_pr');
  const marker = 'Source workflow run: ' + id;
  const candidates = prs.filter(pr => typeof pr.body === 'string' && pr.body.split(/\r?\n/).includes(marker));
  if (candidates.length > 1) return blocked('ambiguous_lineup_pr');
  const pr = candidates[0];
  const waiting = now - pending.requestedAt >= publicationTimeout ? 'publication_delayed' : 'awaiting_publication';
  if (!pr) {
    if (waiting === 'publication_delayed')
      return reconcileSuperseded({ pending, observation, now, clock, read, save, prs });
    return { status: waiting, runId: id };
  }
  const details = await read('/pulls/' + pr.number);
  if (!ownPR(details) || details.number !== pr.number ||
      typeof details.body !== 'string' || !details.body.split(/\r?\n/).includes(marker)) {
    return blocked('lineup_pr_identity_mismatch');
  }
  if (details.state === 'closed' && details.merged === false) {
    await save({ pending: null, closedAt: clock() });
    return { status: 'publication_rejected', runId: id, pr: pr.number };
  }
  if (now - pending.requestedAt >= 5 * minute && details.merged === false && details.mergeable_state === 'behind' &&
      details.state === 'open' && details.draft === false && validSHA(details.head.sha) &&
      pr.head.sha === details.head.sha) {
    return { recovery: { pr: pr.number, head: details.head.sha, marker, runId: id } };
  }
  const times = seenFeedTimes(observation, now);
  const mergedAt = Date.parse(details.merged_at);
  if (details.merged !== true || !Number.isFinite(mergedAt) || mergedAt < pending.requestedAt ||
      !times || times.some((stamp, i) => stamp <= pending.before[i] || stamp < pending.requestedAt)) {
    return { status: waiting, runId: id, pr: pr.number };
  }
  await save({ pending: null, closedAt: clock() });
  return { status: 'published', runId: id, pr: pr.number, feeds: observation.feeds };
}

export async function lineupRefreshTick({ observation, read, send, storage, actorId, clock = Date.now }) {
  const now = clock();
  const state = await storage.get('lineup-refresh-v1') ?? { pending: null, closedAt: null };
  const save = value => storage.put('lineup-refresh-v1', value);
  let recovery;
  if (state.pending) {
    const result = await reconcile({ pending: state.pending, observation, now, clock, read, save, actorId });
    if (!result.recovery) return result;
    recovery = result.recovery;
  }
  if (state.closedAt !== null && now - state.closedAt < 10 * minute) return blocked('lineup_cooldown');
  if (!['refresh_due', 'stale'].includes(observation?.state)) return blocked('lineup_not_due');
  const before = seenFeedTimes(observation, now);
  const checkedAt = Date.parse(observation?.checkedAt);
  if (!before || !Number.isFinite(checkedAt) || checkedAt > now ||
      now - checkedAt > minute || before.every(value => now - value < 20 * minute)) {
    return blocked('invalid_lineup_freshness');
  }
  const busy = await currentWork(read, recovery);
  if (busy) return blocked(busy);
  const requestedAt = clock();
  if (requestedAt - checkedAt > minute) return blocked('lineup_observation_expired');

  const pending = { before, requestedAt, runId: null };
  await save({ ...state, pending });
  try {
    const response = await send(lineupDispatchRequest());
    const receipt = response.status === 200 ? await response.json() : null;
    if (!positive(receipt?.workflow_run_id)) return { status: 'uncertain', reason: 'lineup_run_id_missing' };
    pending.runId = receipt.workflow_run_id;
    await save({ ...state, pending });
    return { status: 'acknowledged', runId: pending.runId,
      ...(recovery ? { replacedRunId: recovery.runId, pr: recovery.pr } : {}) };
  } catch {
    return { status: 'uncertain', reason: 'lineup_dispatch_unconfirmed' };
  }
}
