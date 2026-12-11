// Display-only source observation; never an analytical confirmation.
function fanGoalieSource(game, team, diagnostic, published, roster, starters, now = Date.now()) {
  const gameId = game?.id || game?.gameId;
  const opponent = team === game?.homeTeam?.abbrev ? game.awayTeam?.abbrev :
    team === game?.awayTeam?.abbrev ? game.homeTeam?.abbrev : null;
  const date = game?.gameDate;
  const checked = Date.parse(diagnostic?.checkedAt);
  const updated = Date.parse(published?.updatedAt);
  const start = Date.parse(game?.startTimeUTC);
  if (game?.gameScheduleState && game.gameScheduleState !== 'OK') return null;
  if (game?.gameState && !['FUT', 'PRE'].includes(game.gameState)) return null;
  if (!gameId || !opponent || !date || !starters || !Number.isFinite(checked) ||
      !Number.isFinite(updated) || !Number.isFinite(start) || now >= start ||
      checked > updated || updated > now || now - checked > 24 * 3600000 ||
      updated - checked > 30 * 60000) return null;
  const matches = x => String(x.gameId) === String(gameId) && x.team === team && x.date === date;
  const conflict = [...(published?.conflicts || []), ...(starters?.conflicts || [])].some(x =>
      x.team === team && (!x.date || x.date === date) && (x.gameId == null || String(x.gameId) === String(gameId)));
  const rows = (diagnostic?.matches || []).filter(matches);
  const exports = (published?.games || []).filter(matches);
  if (rows.length !== 1 || exports.length !== 1) return null;
  const row = rows[0], validated = exports[0];
  if (row.opponent !== opponent || validated.opponent !== opponent ||
      typeof row.goalie !== 'string' || row.goalie !== validated.goalie ||
      !['confirmed', 'projected'].includes(row.status) ||
      !/^https:\/\/www\.rotowire\.com\/hockey\/starting-goalies\.php(?:\?[^#]*)?$/.test(diagnostic.source) ||
      row.source !== validated.source ||
      (row.source !== diagnostic.source &&
       !/^https:\/\/www\.rotowire\.com\/hockey\/headlines\/[a-z0-9-]+$/.test(row.source)) ||
      !roster?.goalies?.some(name => typeof name === 'string' && name.toLowerCase() === row.goalie.toLowerCase())) return null;
  if (Date.parse(row.startTimeUTC) !== start || Date.parse(validated.startTimeUTC) !== start ||
      !['confirmed', 'projected'].includes(validated.status)) return null;
  const expectedId = roster.playerIds?.[row.goalie];
  if (!/^\d+$/.test(String(expectedId)) || String(validated.goalieId) !== String(expectedId)) return null;
  const confirmed = row.status === 'confirmed' && validated.status === 'confirmed' &&
    validated.confirmationBasis === 'explicit_pregame_report' &&
    typeof validated.confirmationEvidence === 'string' && validated.confirmationEvidence.trim() && !conflict;
  const source = confirmed ? row.source : diagnostic.source;
  return {name: row.goalie, playerId: Number(expectedId), sourceStatus: row.status, status: confirmed ? 'confirmed' : 'projected', checkedAt: diagnostic.checkedAt, source,
    conflict, stale: now - checked > 30 * 60000};
}
function officialFanGoalie(game, team, audit) {
  if (!['OFF', 'FINAL'].includes(game?.gameState) ||
      audit?.source !== 'official_nhl_final_boxscore') return null;
  const games = Array.isArray(audit.games) ? audit.games : [];
  const matches = games.filter(row => row?.gameId === game.id && row.gameDate === game.gameDate);
  if (matches.length !== 1) return null;
  const row = matches[0];
  if (row.away?.team !== game.awayTeam?.abbrev || row.home?.team !== game.homeTeam?.abbrev) return null;
  const side = [row.away, row.home].find(entry => entry.team === team);
  if (!side?.starterVerified || !Array.isArray(side.participants)) return null;
  const starters = side.participants.filter(player => player?.starter === true);
  const player = starters[0];
  if (starters.length !== 1 || player.playerId !== side.startingGoalieId ||
      !Number.isSafeInteger(player.playerId) || player.playerId <= 0 ||
      typeof player.name !== 'string' || !player.name.trim()) return null;
  return {name: player.name, playerId: player.playerId, status: 'started',
    source: 'https://www.nhl.com/gamecenter/' + game.id + '/boxscore'};
}

function fanGoalieText(observation) {
  if (!observation) return 'Žádný ověřitelný údaj zdroje pro tento zápas.';
  const state = observation.stale ? 'Starší údaj (aktuálnost neověřena)' : 'Údaj zdroje';
  const status = observation.status === 'confirmed' && !observation.stale ? 'potvrzen podle RotoWire' :
    observation.sourceStatus === 'confirmed' ? 'zdroj uvádí potvrzení, aktuální start není ověřen' : 'očekávaný podle RotoWire';
  return `${state}: ${observation.name} · ${status}${observation.conflict ? ' · rozpor mezi zdroji, start není ověřen' : ''} · kontrola ${new Date(observation.checkedAt).toLocaleString('cs-CZ')}.`;
}
const fanGoalieReads = new WeakMap();
async function readFanGoalieFile(path) {
  const response = await fetch('./'+path+'?t='+Math.floor(Date.now()/60000), {cache:'no-store'});
  return response.ok ? response.json() : null;
}
async function loadFanGoaliePanel(game, root, read = readFanGoalieFile, now = Date.now(), teams) {
  if (!root) return;
  const files = ['rotowire_goalies_diagnostic.json','rotowire_goalies.json','nhl_rosters.json','starting_goalies.json'];
  const request = () => Promise.all(files.map(async file => {
    try { return await read(file); } catch { return null; }
  }));
  // Share an in-flight request only. Never cache a failure or an old snapshot for
  // the lifetime of a game object.
  if (read === readFanGoalieFile && !fanGoalieReads.has(game)) {
    const pending = request();
    fanGoalieReads.set(game, pending);
    pending.finally(() => { if (fanGoalieReads.get(game) === pending) fanGoalieReads.delete(game); });
  }
  const [diagnostic, published, rosters, starters] = await (read === readFanGoalieFile ? fanGoalieReads.get(game) : request());
  if (!root.isConnected) return;
  root.replaceChildren();
  for (const team of (teams || [game.awayTeam?.abbrev, game.homeTeam?.abbrev]).filter(Boolean)) {
    const roster = Object.values(rosters?.teams || {}).find(row => row.abbrev === team);
    const observation = fanGoalieSource(game, team, diagnostic, published, roster, starters, now);
    const card = root.ownerDocument.createElement('div');
    card.className = 'fan-goalie-card';
    card.style.cssText = 'padding:12px;border:1px solid #306a8c;border-radius:12px;background:#0b1b35;overflow-wrap:anywhere';
    // Premium presentation only in the native pregame panel. The observation
    // remains the same validated object used by the original text renderer.
    if (root.id === 'matchPregameGoalies' && root.ownerDocument.body.classList.contains('fan-native')) {
      const doc = root.ownerDocument;
      const add = (tag, cls, text, parent = card) => {
        const node = doc.createElement(tag); node.className = cls;
        if (text != null) node.textContent = text; parent.appendChild(node); return node;
      };
      card.classList.add('pregame-goalie-profile');
      card.dataset.team = team;
      const header = add('div', 'pregame-goalie-heading');
      const code = /^[A-Z]{2,4}$/.test(team) ? team : '';
      if (code) {
        const mark = add('img', 'pregame-goalie-logo', null, header);
        mark.alt = ''; mark.src = 'https://assets.nhle.com/logos/nhl/svg/' + code + '_dark.svg';
        mark.onerror = () => { mark.hidden = true; };
      }
      add('b', 'pregame-goalie-team', team, header);
      if (!observation) {
        add('p', 'pregame-goalie-empty', fanGoalieText(null));
        root.appendChild(card); continue;
      }
      const season = String(game.season || '');
      if (code && /^\d{8}$/.test(season) && Number.isSafeInteger(observation.playerId) && observation.playerId > 0) {
        const face = add('img', 'pregame-goalie-face');
        face.alt = ''; face.width = 100; face.height = 100;
        face.loading = 'lazy'; face.decoding = 'async';
        face.onerror = () => { face.hidden = true; };
        face.src = 'https://assets.nhle.com/mugs/nhl/' + season + '/' + code + '/' + observation.playerId + '.png';
      }
      add('strong', 'pregame-goalie-name', observation.name);
      const confirmed = observation.status === 'confirmed' && !observation.stale && !observation.conflict;
      const label = observation.conflict ? 'Rozpor zdrojů' : observation.stale ? 'Starší údaj' :
        confirmed ? 'Potvrzen podle RotoWire' : 'Očekávaný podle RotoWire';
      card.dataset.observation = confirmed ? 'confirmed' : observation.conflict ? 'conflict' : observation.stale ? 'stale' : 'projected';
      add('span', 'pregame-goalie-badge', label);
      if (!confirmed) {
        const caution = observation.stale || observation.conflict || observation.sourceStatus === 'confirmed' ? 'Aktuální start není ověřen' : 'Start není potvrzen';
        add('small', 'pregame-goalie-caution', caution + (observation.sourceStatus === 'confirmed' ? ' (zdroj uvádí potvrzení)' : ''));
      }
      const checked = new Date(observation.checkedAt);
      const time = add('time', 'pregame-goalie-checked', 'Kontrola: ' + checked.toLocaleString('cs-CZ', {day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Prague'}));
      time.dateTime = checked.toISOString();
      time.title = checked.toLocaleString('cs-CZ', {timeZone:'Europe/Prague'});
      const link = add('a', 'pregame-goalie-source', 'RotoWire ↗');
      link.href = observation.source; link.target = '_blank'; link.rel = 'noopener noreferrer';
      root.appendChild(card); continue;
    }
    const title = root.ownerDocument.createElement('b'); title.textContent = team; card.appendChild(title);
    const p = root.ownerDocument.createElement('p'); p.textContent = fanGoalieText(observation); card.appendChild(p);
    if (observation) {
      const link = root.ownerDocument.createElement('a'); link.href = observation.source;
      link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = 'RotoWire ↗'; card.appendChild(link);
    }
    root.appendChild(card);
  }
}
if (typeof module !== 'undefined') module.exports = {fanGoalieSource, fanGoalieText, loadFanGoaliePanel, officialFanGoalie};
