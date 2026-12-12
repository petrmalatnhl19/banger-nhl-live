const minute = 60_000;
const slotLength = 5 * minute;
const scheduleUrl = 'https://api-web.nhle.com/v1/schedule/now';
const dispatchWorkflow = 'factor-lab-transport-probe.yml';

export function targetGames(schedule, scheduledAt, observedAt) {
  const games = new Map();
  for (const day of schedule.gameWeek) {
    for (const game of day.games) {
      if (game.gameType !== 2 || !['FUT', 'PRE'].includes(game.gameState) ||
          game.gameScheduleState !== 'OK' || !/^\d{10}$/.test(String(game.id))) continue;
      const kickoff = Date.parse(game.startTimeUTC);
      const lead = (kickoff - scheduledAt) / minute;
      const observedLead = (kickoff - observedAt) / minute;
      if ([50, 60, 70].some(start => start <= lead && lead < start + 5) &&
          observedLead >= 45 && observedLead <= 75) {
        games.set(String(game.id), kickoff);
      }
    }
  }
  return [...games].sort(([left], [right]) => left.localeCompare(right));
}

export async function pilotTick(scheduledAt, env, request = fetch, clock = Date.now) {
  if (env.PILOT_MODE !== 'measure') return { status: 'disabled' };
  const beganAt = clock();
  if (!Number.isInteger(scheduledAt) || scheduledAt % slotLength !== 0 ||
      beganAt < scheduledAt || beganAt >= scheduledAt + slotLength) return { status: 'stale_slot' };
  const end = Date.parse(env.PILOT_END_UTC);
  if (!Number.isFinite(end) || beganAt >= end) return { status: 'pilot_closed' };
  const repository = env.PILOT_REPOSITORY;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? '') ||
      repository.toLowerCase() === 'petrmalatnhl19/banger-nhl-live' ||
      !env.PILOT_TOKEN) return { status: 'invalid_configuration' };

  const response = await request(scheduleUrl, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return { status: 'schedule_error', http: response.status };

  const schedule = await response.json();
  const dispatchedAt = clock();
  if (dispatchedAt >= end || dispatchedAt >= scheduledAt + slotLength) return { status: 'stale_slot' };
  const games = targetGames(schedule, scheduledAt, dispatchedAt);
  if (games.length === 0) return { status: 'no_target_games' };
  const dispatch = await request(
    `https://api.github.com/repos/${repository}/actions/workflows/${dispatchWorkflow}/dispatches`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${env.PILOT_TOKEN}`,
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2026-03-10',
        'User-Agent': 'Banger-Factor-Lab-Transport-Pilot',
      },
      body: JSON.stringify({
        ref: 'main',
        inputs: { packet: JSON.stringify({ scheduledAt, dispatchedAt, games }) },
      }),
      signal: AbortSignal.timeout(10_000),
    },
  );
  const acknowledgement = dispatch.status === 200 ? await dispatch.json() : {};
  return {
    status: dispatch.ok ? 'accepted' : 'dispatch_error',
    http: dispatch.status,
    runId: acknowledgement.workflow_run_id ?? null,
    scheduledAt,
    dispatchedAt,
    games: games.map(([id]) => id),
  };
}

export default {
  async scheduled(controller, env) {
    try {
      console.log(JSON.stringify(await pilotTick(controller.scheduledTime, env)));
    } catch (error) {
      console.log(JSON.stringify({ status: 'request_failed', scheduledAt: controller.scheduledTime,
        error: error.name }));
    }
  },
};
