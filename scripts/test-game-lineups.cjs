// Run inside Chromium so the HTML table and clock are parsed exactly as on the match page.
module.exports = async function testGameLineups(page, assert) {
  const results = await page.evaluate(() => {
    const box = { id: 2026020001, gameDate: '2026-11-17', awayTeam: {id: 1}, homeTeam: {id: 2}, playerByGameStats: {} };
    const play = { id: box.id, rosterSpots: [], plays: [] };
    const cells = [];
    for (const [index, side] of ['awayTeam', 'homeTeam'].entries()) {
      const players = [];
      const tags = [];
      const count = index ? 5 : 6;
      for (let n = 1; n <= count; n++) {
        const id = 100 * (index + 1) + n;
        const position = n === count ? 'G' : 'C';
        const surname = 'Player' + String.fromCharCode(64 + n);
        players.push({playerId: id, sweaterNumber: n, position});
        play.rosterSpots.push({teamId: index + 1, playerId: id, sweaterNumber: n, positionCode: position, firstName: {default: side}, lastName: {default: surname}});
        tags.push('<font title="Position - ' + side + ' ' + surname + '">' + n + '</font>');
      }
      box.playerByGameStats[side] = { players };
      cells.push('<td>' + tags.join('') + '</td>');
    }
    const html = '<table id="GameInfo"><tr><td>Game 0001</td><td>Final</td><td>Tuesday, November 17, 2026</td></tr></table>' +
      '<table><tr><td>1</td><td>1</td><td>PP</td><td>2:00<br>18:00</td><td>FAC</td><td></td>' + cells.join('') + '</tr></table>';
    const event = {typeDescKey: 'faceoff', timeInPeriod: '02:00', periodDescriptor: {number: 1}, situationCode: '1541', details: {winningPlayerId: 101, losingPlayerId: 201}};
    play.plays = [event];
    function counts(report = html) {
      const template = document.createElement('template');
      template.innerHTML = report;
      const {even, pp, pk} = window.BangerGameLineups.observations(box, play, template.content);
      return [even, pp, pk].flatMap(pair => pair.map(team => team.length));
    }
    const cases = [counts(), counts(html.replace('awayTeam PlayerA','Former Player')), counts(html.replace('Game 0001','Game 0002'))];
    event.situationCode = '0541';
    cases.push(counts());
    event.situationCode = '1541';
    play.plays.push(event);
    cases.push(counts());
    play.plays = [event];
    play.rosterSpots[0].positionCode = 'D';
    try {
      counts();
      throw Error('Mismatched roster role was accepted');
    } catch (error) {
      if (error.message !== 'Nejednoznačná soupiska') throw error;
    }
    return cases;
  });
  assert.deepEqual(results[0], [0,0,1,0,0,1]);
  results.slice(1).forEach(actual => assert.deepEqual(actual, [0,0,0,0,0,0]));
  // Render the actual projection function with isolated, fresh fixtures.
  const projections = await page.evaluate(async () => {
    const oldFetch = window.fetch;
    const arena = document.getElementById('liveArena');
    if(!arena) throw Error('Original match modal is missing');
    const wasHidden = arena.classList.contains('hidden');
    const root = document.createElement('div');
    root.id = 'lineupProjection';
    root.style.width = '100%';
    document.body.append(root);
    arena.classList.remove('hidden');
    const f = [['A One','B Two','C Three'],['D Four','E Five','F Six'],['G Seven','H Eight','I Nine']];
    const d = [['J Ten','K Eleven'],['L Twelve','M Thirteen'],['N Fourteen','O Fifteen']];
    const base = {publishedAt:new Date(Date.now()-7200000).toISOString(),forwards:f,defense:d,goalies:[]};
    const teams = {
      blackhawks:{...base,forwards:[...f,['P Sixteen','Q Seventeen','R Eighteen']]},
      jets:{...base,projectedAlignment:{forwards:11,defense:7,extraForwardUnit:['Cole Koepke','Morgan Barron'],extraDefenders:['Tyrel Bauer']}},
      flames:{...base,partialFormations:[{group:'forwards',sourceLine:4,verifiedPlayers:['Brennan Othmann','Maxim Tsyplakov']}]},
      devils:{...base,forwards:[...f,['P Sixteen','Q Seventeen','R Eighteen']],defense:d.slice(0,2),partialFormations:[{group:'defense',verifiedPlayers:['Declan Chisholm']}]}
    };
    const evidence=Object.fromEntries(Object.entries(teams).map(([key,t])=>[key,{publishedAt:t.publishedAt,publicationProvenance:'validated_this_import',rosterValidatedThisImport:true}]));
    const injuryDiagnostics={injuryAudit:{checkedAt:new Date().toISOString()},teams:{blackhawks:{team:'CHI',publishedSourceTimestamp:base.publishedAt,injuryEvidence:[{player:'B Two',status:'questionable',source:'https://www.nhl.com/news/example',publishedAt:new Date(Date.now()-3600000).toISOString()},{player:'C Three',status:'reported_out',source:'https://www.nhl.com/news/example',publishedAt:new Date(Date.now()-10800000).toISOString()}]}}};
    window.fetch = async url => ({ok:true,json:async()=>String(url).includes('./lineups.json?')?{fetchedAt:new Date().toISOString(),rosterValidated:true,teams}:String(url).includes('./lineup_core_report.json?')?{teams:evidence}:String(url).includes('./lineups_source_diagnostics.json?')?injuryDiagnostics:{}});
    try {
      const results=[];
      const native=document.body.classList.contains('fan-native');
      for(const [away,home] of [['CHI','WPG'],['CGY','NJD']]){
        await bangerOriginalMatchDetail.loadLineupProjection({gameState:'FUT',awayTeam:{abbrev:away},homeTeam:{abbrev:home}});
        results.push({text:root.innerText,overflow:root.scrollWidth>root.clientWidth+2});
      }
      evidence.jets.publicationProvenance='retained_previous';
      evidence.jets.rosterValidatedThisImport=false;
      await bangerOriginalMatchDetail.loadLineupProjection({gameState:'FUT',awayTeam:{abbrev:'CHI'},homeTeam:{abbrev:'WPG'}});
      results.push({text:root.innerText,overflow:root.scrollWidth>root.clientWidth+2});
      injuryDiagnostics.teams.blackhawks.publishedSourceTimestamp=new Date(Date.now()-10800000).toISOString();
      delete evidence.jets;
      await bangerOriginalMatchDetail.loadLineupProjection({gameState:'FUT',awayTeam:{abbrev:'CHI'},homeTeam:{abbrev:'WPG'}});
      results.push({text:root.innerText,overflow:root.scrollWidth>root.clientWidth+2});
      if(native){
        // Native design must not present current team projections as historical match records.
        document.body.append(Object.assign(document.createElement('div'),{id:'actualGameGoalies'}));
        try{
          teams.blackhawks.penaltykill=[['A One','D Four','J Ten','K Eleven']];
          await bangerOriginalMatchDetail.loadLineupProjection({gameState:'FUT',awayTeam:{abbrev:'CHI'},homeTeam:{abbrev:'NJD'}});
          const formation=root.querySelector('details.lineup-formation');
          results.push({names:formation?.querySelectorAll('.native-projection-name').length,pk:root.textContent.includes('PK1'),dateOnly:root.textContent.includes('čas vydání neznámý'),warning:!!root.querySelector('.native-projection-warning'),hints:!!formation?.querySelector('.match-lineup-rink')});
        }finally{document.getElementById('actualGameGoalies')?.remove()}
      }
      return results;
    } finally {window.fetch=oldFetch;root.remove();arena.classList.toggle('hidden',wasHidden);}
  });
  assert.match(projections[0].text,/Projekce 11\+7/);
  assert.match(projections[0].text,/Novější informace o zranění/);
  assert.match(projections[0].text,/B Two\s+⚠ Nejistý start/);
  assert.doesNotMatch(projections[0].text,/C Three\s+⚠/);
  assert.doesNotMatch(projections[1].text,/Novější informace o zranění/);
  assert.doesNotMatch(projections[3].text,/Novější informace o zranění/);
  assert.match(projections[0].text,/Tyrel Bauer/);
  assert.match(projections[0].text,/Cole Koepke/);
  assert.doesNotMatch(projections[0].text,/Neúplná projekce/);
  assert.match(projections[1].text,/Neúplná projekce/);
  assert.match(projections[1].text,/Brennan Othmann/);
  assert.match(projections[1].text,/Declan Chisholm/);
  assert.match(projections[1].text,/4\. útok\s+Brennan Othmann/);
  assert.match(projections[1].text,/Neúplná formace – pořadí neověřeno\s+Declan Chisholm/);
  assert.match(projections[2].text,/Projekce 11\+7/);
  assert.match(projections[2].text,/Zachovaná předchozí projekce/);
  assert.doesNotMatch(projections[3].text,/Tyrel Bauer/);
  assert.equal(projections.some(x=>x.overflow),false);
  if(projections[4]){assert.equal(projections[4].names,3);assert.equal(projections[4].pk,true);assert.equal(projections[4].dateOnly,true);assert.equal(projections[4].warning,false);assert.equal(projections[4].hints,true);}
};
