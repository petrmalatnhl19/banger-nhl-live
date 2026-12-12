// Match each published faceoff to the game roster and the NHL situation at that clock.
window.BangerGameLineups = (() => {
  const sides = ['awayTeam', 'homeTeam'];
  const normalize = value => String(value).normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^A-Z]/g, '');

  function observations(box, play, report) {
    const result = { even: [[], []], pp: [[], []], pk: [[], []] };
    if (box.id !== play.id || !Array.isArray(play.rosterSpots)) return result;
    const info = Array.from(report.querySelectorAll('#GameInfo td'), cell => cell.textContent.trim());
    const day = new Date(box.gameDate + 'T12:00:00Z');
    if (!Number.isFinite(day.valueOf())) return result;
    const reportDate = day.toLocaleDateString('en-US', {weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC'});
    if (!info.includes(reportDate) || !info.includes('Game ' + String(box.id).slice(-4)) || !info.includes('Final')) return result;
    const ids = new Set();
    const role = position => ['C','L','R','LW','RW','F'].includes(position) ? 'F' : position;
    const rosters = sides.map(side => {
      const team = box[side];
      const entries = Object.values(box.playerByGameStats?.[side] || {}).flat();
      const map = new Map();
      for (const player of entries) {
        const spot = play.rosterSpots.find(p => p.teamId === team.id && p.playerId === player.playerId && p.sweaterNumber === player.sweaterNumber);
        if (!Number.isInteger(player.playerId) || player.playerId <= 0 || ids.has(player.playerId) ||
            !spot?.firstName?.default || !spot.lastName?.default || map.has(player.sweaterNumber) ||
            !['F','D','G'].includes(role(player.position)) || role(spot.positionCode) !== role(player.position)) {
          throw Error('Nejednoznačná soupiska');
        }
        ids.add(player.playerId);
        map.set(player.sweaterNumber, { ...player, full: spot.firstName.default + ' ' + spot.lastName.default });
      }
      return map;
    });
    const faceoffs = new Map();
    for (const event of play.plays || []) {
      if (event.typeDescKey !== 'faceoff') continue;
      const key = event.periodDescriptor.number + '/' + event.timeInPeriod;
      faceoffs.set(key, faceoffs.has(key) ? null : event);
    }
    const used = new Set();
    for (const row of report.querySelectorAll('tr')) {
      const cells = row.cells;
      if (cells.length !== 8 || cells[4].textContent.trim() !== 'FAC') continue;
      const clock = cells[3].firstChild?.textContent.trim().padStart(5, '0');
      const period = cells[1].textContent.trim();
      const key = (period === 'OT' ? '4' : period) + '/' + clock;
      const event = faceoffs.get(key);
      if (!event || used.has(key) || !/^1[3-5][3-5]1$/.test(event.situationCode)) continue;
      const counts = [Number(event.situationCode[1]), Number(event.situationCode[2])];
      const groups = sides.map((_, n) => Array.from(cells[n + 6].querySelectorAll('font[title]'), tag => {
        const player = rosters[n].get(Number(tag.textContent.trim()));
        return player && normalize(tag.title.split(' - ').slice(1).join(' - ')) === normalize(player.full) ? player : null;
      }));
      if (groups.some((group, n) => group.includes(null) || group.length !== counts[n] + 1 ||
          new Set(group).size !== group.length || group.filter(p => p.position === 'G').length !== 1)) continue;
      const { winningPlayerId, losingPlayerId } = event.details || {};
      const winner = groups.findIndex(group => group.some(p => p.playerId === winningPlayerId));
      if (winner < 0 || !groups[1 - winner].some(p => p.playerId === losingPlayerId)) continue;
      used.add(key);
      groups.forEach((group, n) => {
        const mode = counts[n] === counts[1-n] ? 'even' : counts[n] > counts[1-n] ? 'pp' : 'pk';
        if (mode === 'even' && counts[n] !== 5) return;
        result[mode][n].push({ clock: key, skaters: group.filter(p => p.position !== 'G') });
      });
    }
    return result;
  }

  // Native UI only: keep official roster and observed combinations distinct.
  function groupObservations(rows) {
    const groups = new Map();
    for (const row of rows) {
      const key = row.skaters.map(p => p.playerId).sort((a,b) => a-b).join('/');
      if (!groups.has(key)) groups.set(key, {skaters:row.skaters, clocks:[]});
      groups.get(key).clocks.push(row.clock);
    }
    return [...groups.values()].sort((a,b) => b.clocks.length-a.clocks.length);
  }
  function node(tag, cls, value) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (value !== undefined) el.textContent = value;
    return el;
  }
  const localized = v => typeof v === 'string' ? v : v?.default || '';
  function nativeTeamTitle(box, side, heading) {
    const club = box[side]?.abbrev || '';
    const title = node('span','native-lineup-team-title');
    if (/^[A-Z]{3}$/.test(club)) {
      const logo = node('img','native-lineup-logo');
      logo.alt = ''; logo.width = 28; logo.height = 28;
      logo.addEventListener('error', () => {logo.hidden=true}, {once:true});
      logo.src = 'https://assets.nhle.com/logos/nhl/svg/'+club+'_dark.svg';
      title.append(logo);
    }
    title.append(node('b','',club || '—'),node('small','',heading));
    return title;
  }
  function decorateTeam(el, box, side) {
    const club = box[side]?.abbrev;
    if (typeof createBangerDetailPresentationHelpers === 'function' && /^[A-Z]{3}$/.test(club)) el.style.setProperty('--lineup-club',createBangerDetailPresentationHelpers().dashClubColor(club));
  }
  function nativeRoster(box, play) {
    const wrap = node('div','native-lineup-rosters');
    const active = ['LIVE','CRIT','OFF','FINAL'].includes(box.gameState);
    wrap.append(node('h4','native-lineup-heading','Soupisky zápasu'),node('p','actual-lineup-note',active?
      'Hráči z oficiálního zápisu NHL. Pořadí v soupisce neoznačuje útočné formace.':
      'Před zápasem nemusí být soupiska potvrzená; uvedení hráči nemusí nastoupit.'));
    sides.forEach((side,n) => {
      const team = node('section','native-lineup-roster');
      decorateTeam(team,box,side);
      team.append(nativeTeamTitle(box,side,n===0?'Hosté':'Domácí'));
      const roster = box.playerByGameStats?.[side] || {};
      for (const [key,label] of [['forwards','Útočníci'],['defense','Obránci'],['goalies','Brankáři']]) {
        const players = Array.isArray(roster[key])?roster[key]:[];
        const section = node('section','native-lineup-role');
        section.append(node('h5','',label+' · '+players.length));
        if (!players.length) section.append(node('p','actual-lineup-note','Údaje zatím nejsou dostupné.'));
        const grid = node('div','native-lineup-players');
        for (const p of players) {
          const card = node('div','native-lineup-player');
          const matches = String(play?.id)===String(box.id)&&Array.isArray(play.rosterSpots)?play.rosterSpots.filter(r=>r.playerId===p.playerId&&r.teamId===box[side]?.id&&r.sweaterNumber===p.sweaterNumber):[];
          const verified = matches.length===1&&localized(matches[0].firstName)&&localized(matches[0].lastName)?localized(matches[0].firstName)+' '+localized(matches[0].lastName):'';
          const full = verified || localized(p.fullName) || [localized(p.firstName),localized(p.lastName)].filter(Boolean).join(' ') || localized(p.name) || 'Neznámý hráč';
          const club = box[side]?.abbrev, season = String(box.season);
          const face = node('span','native-lineup-face');
          face.append(node('span','','●'));
          if (Number.isSafeInteger(p.playerId)&&p.playerId>0&&/^\d{8}$/.test(season)&&/^[A-Z]{3}$/.test(club)) {
            const img = node('img');img.alt='';img.width=34;img.height=34;img.loading='lazy';img.decoding='async';
            img.addEventListener('error',()=>{img.hidden=true},{once:true});
            img.src='https://assets.nhle.com/mugs/nhl/'+season+'/'+club+'/'+p.playerId+'.png';
            face.append(img);
          }
          const info = node('div','native-lineup-person');
          info.append(node('b','',full));
          const jersey = Number.isInteger(p.sweaterNumber)&&p.sweaterNumber>=0?'#'+p.sweaterNumber:'';
          const position = typeof p.position==='string'?p.position:'';
          if (jersey||position) info.append(node('small','',[jersey,position].filter(Boolean).join(' · ')));
          card.append(face,info);grid.append(card);
        }
        section.append(grid);team.append(section);
      }
      wrap.append(team);
    });
    return wrap;
  }
  function nativeObservations(box, rows, mode) {
    const wrap = node('div','native-lineup-observations');
    rows?.forEach((team,n) => {
      if (!team.length) return;
      const groups=groupObservations(team);
      const list=node('details','native-lineup-fold');
      decorateTeam(list,box,sides[n]);
      const summary=node('summary');
      summary.append(nativeTeamTitle(box,sides[n],n===0?'Hosté':'Domácí'),node('span','native-lineup-count',team.length+' vhazování · '+groups.length+' kombinací'));
      list.append(summary);
      for (const {skaters,clocks} of groups) {
        const card=node('article','native-lineup-combination');
        const head=node('div','native-lineup-combo-head');
        head.append(node('b','','Zaznamenaná kombinace'),node('small','',clocks.length+'× při vhazování'));
        card.append(head);
        const forwards=skaters.filter(p=>p.position!=='D'),defense=skaters.filter(p=>p.position==='D');
        const blocks=mode==='even'&&forwards.length===3&&defense.length===2?[['Útočníci',forwards],['Obránci',defense]]:[['Hráči na ledě',skaters]];
        for (const [label,players] of blocks) {
          const role=node('div','native-lineup-combo-role');
          role.append(node('small','',label));
          const names=node('div','native-lineup-combo-names');
          for (const p of players) names.append(node('span','',p.full));
          role.append(names);card.append(role);
        }
        const times=node('details','native-lineup-times');
        times.append(node('summary','','Časy vhazování ('+clocks.length+')'));
        const labels=node('div','native-lineup-clock-list');
        for (const clock of clocks) {
          const [p,t]=clock.split('/');
          labels.append(node('span','',p+'. tř. '+t));
        }
        times.append(labels);card.append(times);list.append(card);
      }
      wrap.append(list);
    });
    return wrap;
  }

  function attach(root, box, rosterHtml, getPlay) {
    const buttons = Array.from(root.parentElement.querySelectorAll('[data-lineup-mode]'));
    const native = document.body.classList.contains('fan-native');
    const generation = Symbol('lineup');
    if(native)root.nativeLineupGeneration=generation;
    let mode = native ? buttons.find(b=>b.getAttribute('aria-pressed')==='true')?.dataset.lineupMode || 'even' : 'even';
    let request;
    let observed, rosterPlay;
    let failed = false;
    const final = ['OFF','FINAL'].includes(box.gameState);
    function render() {
      if(native&&root.nativeLineupGeneration!==generation)return;
      const panel = document.createElement('div');
      if (native) panel.className='native-lineup-panel';
      const note = document.createElement('p');
      note.className = 'actual-lineup-note';
      const rows = observed?.[mode];
      note.textContent = !final ? 'Kombinace při vhazování jsou dostupné až po konečném zápisu.' :
        !observed && !failed ? 'Načítám zápis vhazování…' :
        rows?.some(team => team.length) ? 'Hráči na ledě při vhazování podle NHL. Čas označuje okamžik ve třetině.' :
        'Pro tuto situaci nejsou ověřená vhazování k dispozici.';
      if (native) panel.append(node('h4','native-lineup-heading','Kombinace při vhazování'));
      panel.append(note);
      if (native && rows?.some(team=>team.length)) panel.append(node('p','actual-lineup-note','Shodné skupiny jsou seskupené podle hráčů, nikoli podle pořadí formací. Četnost vhazování není čas na ledě.'));
      if (mode !== 'even') {
        const ranking = document.createElement('p');
        ranking.textContent = mode === 'pp' ? 'Pořadí PP1 / PP2 není potvrzené.' : 'Pořadí PK1 / PK2 není potvrzené.';
        panel.append(ranking);
      }
      if (native) {
        panel.append(nativeObservations(box,rows,mode));
        root.replaceChildren(...(mode==='even'?[nativeRoster(box,rosterPlay)]:[]),panel);
        return;
      }
      rows?.forEach((team, n) => {
        if (!team.length) return;
        const list = document.createElement('details');
        const title = document.createElement('summary');
        title.textContent = box[sides[n]].abbrev + ' · vhazování (' + team.length + ')';
        list.append(title);
        for (const {clock, skaters} of team) {
          const line = document.createElement('p');
          const [period, time] = clock.split('/');
          const names = players => players.map(p => p.full).join(' · ');
          const forwards = skaters.filter(p => p.position !== 'D');
          const defense = skaters.filter(p => p.position === 'D');
          const formation = mode === 'even' && forwards.length === 3 && defense.length === 2
            ? 'Útok: ' + names(forwards) + ' / Obrana: ' + names(defense) : names(skaters);
          line.textContent = period + '. tř. ' + time + ' · ' + formation;
          list.append(line);
        }
        panel.append(list);
      });
      root.innerHTML = mode === 'even' ? rosterHtml : '';
      root.prepend(panel);
    }
    function load() {
      if (!final || request) return;
      if (!/^\d{10}$/.test(box.id) || !/^\d{8}$/.test(box.season)) {
        failed = true;
        render();
        return;
      }
      const url = 'https://www.nhl.com/scores/htmlreports/' + box.season + '/PL' + String(box.id).slice(4) + '.HTM';
      request = Promise.all([Promise.resolve(getPlay(box.id)).then(play=>{rosterPlay=play;return play}), fetch(url, {signal: AbortSignal.timeout(12000)}).then(r => {
        if (!r.ok) throw Error('Zápis není dostupný');
        return r.text();
      })]).then(([play, html]) => {
        const template = document.createElement('template');
        template.innerHTML = html;
        observed = observations(box, play, template.content);
      }).catch(() => { failed = true; }).finally(() => { if (root.isConnected) render(); });
    }
    buttons.forEach(button => {
      button.disabled = false;
      if(native)button.setAttribute('aria-pressed',String(button.dataset.lineupMode===mode));
      button.onclick = () => {
        mode = button.dataset.lineupMode;
        buttons.forEach(b => b.setAttribute('aria-pressed', String(b === button)));
        render();
        load();
      };
    });
    render();
    const pane = root.closest('[data-match-pane]');
    const tab = document.querySelector('[data-match-tab="actual-lineups"]');
    tab?.addEventListener('click', load, {once: true});
    if (!pane?.classList.contains('hidden')) load();
  }
  return { attach, observations, groupObservations };
})();
