const NHL_SCORE = 'https://api-web.nhle.com/v1/score/';
const MINUTE = 60_000;
// Allow lead time for GitHub queueing, collection and the downstream dry-run.
const OPEN = 105 * MINUTE;
const CLOSE = 50 * MINUTE;
const eastern = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
});

export async function inspectPregameSchedule(fetcher, now) {
  const dates = new Set([eastern.format(now), eastern.format(now + OPEN)]);
  const games = new Map();
  try {
    for (const date of dates) {
      const response = await fetcher(NHL_SCORE + date, {
        redirect: 'error', signal: AbortSignal.timeout(6000),
        headers: {Accept: 'application/json'},
      });
      if (!response.ok) return null;
      const data = await response.json();
      if (data.currentDate !== date || !Array.isArray(data.games) || data.games.length > 32) return null;
      for (const game of data.games) {
        const kickoff = Date.parse(game?.startTimeUTC);
        if (!Number.isSafeInteger(game?.id) || game.id <= 0 || game.gameDate !== date ||
            !Number.isFinite(kickoff) || !game.startTimeUTC.endsWith('Z') ||
            typeof game.gameScheduleState !== 'string' || typeof game.gameState !== 'string' ||
            games.has(game.id)) return null;
        games.set(game.id, {id: game.id, kickoff,
          upcoming: game.gameScheduleState === 'OK' && ['FUT', 'PRE'].includes(game.gameState)});
      }
    }
  } catch {
    return null;
  }
  return [...games.values()].filter(game => game.upcoming && inCollectionWindow(game, now))
    .sort((a, b) => a.kickoff - b.kickoff);
}

export function inCollectionWindow(game, now) {
  const remaining = game.kickoff - now;
  return remaining >= CLOSE && remaining <= OPEN;
}
