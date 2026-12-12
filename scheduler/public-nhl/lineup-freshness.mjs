const publication = 'https://petrmalatnhl19.github.io/banger-nhl-live/';
const minute = 60_000;
const maxBytes = 256 * 1024;
const files = [
  ['lineups', 'lineups.json', 'fetchedAt', data => data.rosterValidated === true && validTeams(data.teams)],
  ['starters', 'starting_goalies.json', 'updatedAt', data => validTeams(data.teams)],
  ['goalieCheck', 'rotowire_goalies_diagnostic.json', 'checkedAt', data => Array.isArray(data.matches)],
];

function validTeams(teams) {
  return teams && typeof teams === 'object' && !Array.isArray(teams);
}

async function readTimestamp(file, field, valid, slot, fetcher) {
  const url = new URL(file, publication);
  url.searchParams.set('lineup_freshness_slot', String(slot));
  let response;
  try {
    response = await fetcher(url.href, {
      method: 'GET',
      redirect: 'manual',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    return { error: 'request_failed' };
  }
  if (!response.ok) return { error: 'http_error', status: response.status };
  if (Number(response.headers.get('content-length')) > maxBytes) {
    return { error: 'payload_too_large' };
  }

  try {
    const body = await response.text();
    if (body.length > maxBytes) return { error: 'payload_too_large' };
    const data = JSON.parse(body);
    const stamp = data?.[field];
    if (typeof stamp !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(stamp) || !valid(data)) {
      return { error: 'invalid_snapshot' };
    }
    const timestamp = Date.parse(stamp);
    return Number.isFinite(timestamp) ? { timestamp } : { error: 'invalid_snapshot' };
  } catch {
    return { error: 'invalid_snapshot' };
  }
}

function snapshotState(snapshot, observedAt) {
  if (snapshot.error) return { state: 'unavailable', ...snapshot };
  const age = observedAt - snapshot.timestamp;
  if (age < 0) return { state: 'unavailable', error: 'future_timestamp' };
  return {
    state: age >= 30 * minute ? 'stale' : age >= 20 * minute ? 'refresh_due' : 'current',
    timestamp: new Date(snapshot.timestamp).toISOString(),
    ageSeconds: Math.floor(age / 1_000),
  };
}

export async function observeLineupFreshness(scheduledTime, {
  fetcher = (...args) => globalThis.fetch(...args), clock = Date.now,
} = {}) {
  const slot = Math.floor(scheduledTime / (5 * minute));
  const snapshots = await Promise.all(files.map(async ([name, file, field, valid]) => [
    name, await readTimestamp(file, field, valid, slot, fetcher),
  ]));
  const observedAt = clock();
  const feeds = Object.fromEntries(snapshots.map(([name, snapshot]) => [name, snapshotState(snapshot, observedAt)]));
  const states = Object.values(feeds).map(feed => feed.state);
  const state = ['unavailable', 'stale', 'refresh_due', 'current'].find(value => states.includes(value));
  return {
    kind: 'LINEUP_FRESHNESS_SHADOW',
    checkedAt: new Date(observedAt).toISOString(),
    scheduledAt: new Date(scheduledTime).toISOString(),
    state,
    feeds,
  };
}
