// Display-only source observation; never an analytical confirmation.
function fanGoalieSource(game, team, diagnostic, published, roster, starters, now = Date.now()) {
  const gameId = game?.id || game?.gameId;
  const opponent = team === game?.homeTeam?.abbrev ? game.awayTeam?.abbrev :
    team === game?.awayTeam?.abbrev ? game.homeTeam?.abbrev : null;
  const date = game?.gameDate;
  const checked = Date.parse(diagnostic?.checkedAt);
  const updated = Date.parse(published?.updatedAt);
  const start = Date.parse(game?.startTimeUTC);
  if (!gameId || !opponent || !date || !Number.isFinite(checked) ||
      !Number.isFinite(updated) || !Number.isFinite(start) || now >= start ||
      checked > updated || updated > now || now - checked > 30 * 60000 ||
      updated - checked > 30 * 60000) return null;
  const matches = x => String(x.gameId) === String(gameId) && x.team === team && x.date === date;
  if ([...(published?.conflicts || []), ...(starters?.conflicts || [])].some(x =>
      x.team === team && (!x.date || x.date === date) && (x.gameId == null || String(x.gameId) === String(gameId)))) return null;
  const rows = (diagnostic?.matches || []).filter(matches);
  const exports = (published?.games || []).filter(matches);
  if (rows.length !== 1 || exports.length !== 1) return null;
  const row = rows[0], validated = exports[0];
  if (row.opponent !== opponent || validated.opponent !== opponent ||
      typeof row.goalie !== 'string' || row.goalie !== validated.goalie ||
      !['confirmed', 'projected'].includes(row.status) ||
      row.source !== diagnostic.source ||
      !/^https:\/\/www\.rotowire\.com\/hockey\/starting-goalies\.php(?:\?|$)/.test(row.source) ||
      !roster?.goalies?.some(name => typeof name === 'string' && name.toLowerCase() === row.goalie.toLowerCase())) return null;
  return {name: row.goalie, sourceStatus: row.status, checkedAt: diagnostic.checkedAt, source: row.source};
}
if (typeof module !== 'undefined') module.exports = {fanGoalieSource};
