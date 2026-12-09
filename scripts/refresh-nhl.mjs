import { mkdir, writeFile,rename } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const BASE = 'https://api-web.nhle.com/v1';
const name = value => typeof value === 'string' ? value : value?.default || '';
const number = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
const team = t => ({ abbrev: String(t?.abbrev || ''), name: name(t?.placeName) || name(t?.name), score: number(t?.score) });
export const gameView = g => ({ id: g.id, startTimeUTC: g.startTimeUTC, gameState: g.gameState, awayTeam: team(g.awayTeam), homeTeam: team(g.homeTeam), period: number(g.periodDescriptor?.number), clock: g.clock?.timeRemaining || null });
export const standingsView = t => ({ teamName: name(t.teamName), teamAbbrev: name(t.teamAbbrev), conference: name(t.conferenceName), division: name(t.divisionName), conferenceRank: number(t.conferenceSequence), divisionRank: number(t.divisionSequence), gamesPlayed: number(t.gamesPlayed), wins: number(t.wins), losses: number(t.losses), otLosses: number(t.otLosses), points: number(t.points), goalFor: number(t.goalFor), goalAgainst: number(t.goalAgainst) });
export const leaderView = p => ({ name: [name(p.firstName), name(p.lastName)].filter(Boolean).join(' '), team: name(p.teamAbbrev), value: number(p.value) });
export async function collect(fetcher = fetch, now = new Date()) {
  const date = now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' });
  const get = async (path) => {const r = await fetcher(BASE + path, { signal: AbortSignal.timeout(20000), headers: { Accept: 'application/json' } }); if (!r.ok) throw Error(`${path}: HTTP ${r.status}`); return r.json(); };
  const array = (x,k) => { if (!Array.isArray(x[k])) throw Error(`Missing ${k}`); return x[k]; };
  const days = Array.from({length: 7}, (_,i) => new Date(Date.parse(date+'T12:00:00Z')+(i-3)*86400000).toISOString().slice(0,10));
  const scores = Object.fromEntries(await Promise.all(days.map(async day=>[day,array(await get('/score/'+day),'games').map(gameView)])));
  const [standings,skaters,goalies] = await Promise.all([get('/standings/now'),get('/skater-stats-leaders/current?limit=20'),get('/goalie-stats-leaders/current?limit=20')]);
  return { updatedAt: now.toISOString(), scores, standings: array(standings,'standings').map(standingsView), skaters: Object.fromEntries(['goals','assists','points'].map(k=>[k,array(skaters,k).map(leaderView)])), goalies: Object.fromEntries(['wins','savePctg','goalsAgainstAverage','shutouts'].map(k=>[k,array(goalies,k).map(leaderView)])) };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const data = await collect();
  await mkdir('data', {recursive:true});
  await writeFile('data/nhl.json.tmp', JSON.stringify(data));
  await rename('data/nhl.json.tmp','data/nhl.json');
  console.log(`NHL snapshot ${data.updatedAt}: ${Object.keys(data.scores).length} days, ${data.standings.length} clubs`);
}
