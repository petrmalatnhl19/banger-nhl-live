import { mkdir, writeFile,rename } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { fetchReportPage as fetchWithRetry } from './refresh-player-stats.mjs';

const BASE = 'https://api-web.nhle.com/v1';
const name = value => typeof value === 'string' ? value : value?.default || '';
const number = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
const team = t => ({ abbrev: String(t?.abbrev || ''), name: name(t?.placeName) || name(t?.name), score: number(t?.score) });
export const gameView = g => ({ id: g.id, startTimeUTC: g.startTimeUTC, gameState: g.gameState, gameScheduleState: g.gameScheduleState, awayTeam: team(g.awayTeam), homeTeam: team(g.homeTeam), period: number(g.periodDescriptor?.number), clock: g.clock?.timeRemaining || null });
export const standingsView = t => ({ teamName: name(t.teamName), teamAbbrev: name(t.teamAbbrev), conference: name(t.conferenceName), division: name(t.divisionName), conferenceRank: number(t.conferenceSequence), divisionRank: number(t.divisionSequence), gamesPlayed: number(t.gamesPlayed), wins: number(t.wins), losses: number(t.losses), otLosses: number(t.otLosses), points: number(t.points), goalFor: number(t.goalFor), goalAgainst: number(t.goalAgainst) });
export const leaderView = p => ({ name: [name(p.firstName), name(p.lastName)].filter(Boolean).join(' '), team: name(p.teamAbbrev), value: number(p.value) });
export async function collect(fetcher = fetch, now = new Date()) {
  const date = now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });
  const get = async (path) => {const r = await fetchWithRetry(fetcher, BASE + path); if (!r.ok) throw Error(`${path}: HTTP ${r.status}`); return r.json(); };
  const array = (x,k) => { if (!Array.isArray(x[k])) throw Error(`Missing ${k}`); return x[k]; };
  const days = Array.from({length: 7}, (_,i) => new Date(Date.parse(date+'T12:00:00Z')+(i-3)*86400000).toISOString().slice(0,10));
  const scores = Object.fromEntries(await Promise.all(days.map(async day=>[day,array(await get('/score/'+day),'games').map(gameView)])));
  const [standings,skaters,goalies] = await Promise.all([get('/standings/now'),get('/skater-stats-leaders/current?limit=20'),get('/goalie-stats-leaders/current?limit=20')]);
  return { updatedAt: now.toISOString(), scores, standings: array(standings,'standings').map(standingsView), skaters: Object.fromEntries(['goals','assists','points'].map(k=>[k,array(skaters,k).map(leaderView)])), goalies: Object.fromEntries(['wins','savePctg','goalsAgainstAverage','shutouts'].map(k=>[k,array(goalies,k).map(leaderView)])) };
}
export function validateSnapshot(data) {
  const validTeam = t => typeof t === 'string' && /^[A-Z]{3}$/.test(t);
  if (!Number.isFinite(Date.parse(data.updatedAt))) throw Error('Invalid snapshot timestamp');
  if (!data.scores || typeof data.scores !== 'object' || Array.isArray(data.scores) || Object.keys(data.scores).length !== 7) throw Error('Incomplete schedule window');
  const days = Object.keys(data.scores).sort();
  const first = Date.parse(days[0]+'T12:00:00Z');
  if (!Number.isFinite(first) || days.some((day,i)=>new Date(first+i*86400000).toISOString().slice(0,10)!==day)) throw Error('Nonconsecutive schedule window');
  for (const [day,games] of Object.entries(data.scores)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Array.isArray(games)) throw Error('Invalid schedule day');
    const ids = new Set();
    for (const g of games) {
      if (!Number.isSafeInteger(g.id) || g.id <= 0 || ids.has(g.id) ||
          !Number.isFinite(Date.parse(g.startTimeUTC)) ||
          !validTeam(g.homeTeam?.abbrev) || !validTeam(g.awayTeam?.abbrev) ||
          g.homeTeam.abbrev === g.awayTeam.abbrev) throw Error('Invalid game identity');
      ids.add(g.id);
    }
  }
  if (data.standings.length !== 32 || new Set(data.standings.map(t=>t.teamAbbrev)).size !== 32 ||
      data.standings.some(t=>!validTeam(t.teamAbbrev))) throw Error('Incomplete NHL standings');
  for (const [group,keys] of [[data.skaters,['goals','assists','points']],[data.goalies,['wins','savePctg','goalsAgainstAverage','shutouts']]]) {
    if (!group || typeof group !== 'object' || keys.some(k=>!Object.hasOwn(group,k))) throw Error('Missing leaderboard category');
    for (const rows of keys.map(k=>group[k])) {
      if (!Array.isArray(rows) || !rows.length || rows.some(p=>!p.name || !Number.isFinite(p.value))) throw Error('Invalid leaderboard');
    }
  }
  return data;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = validateSnapshot(await collect());
  await mkdir('data', {recursive:true});
  await writeFile('data/nhl.json.tmp', JSON.stringify(data));
  await rename('data/nhl.json.tmp','data/nhl.json');
  console.log(`NHL snapshot ${data.updatedAt}: ${Object.keys(data.scores).length} days, ${data.standings.length} clubs`);
}
