'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {chromium,devices}=require('playwright');
const {game,play}=require('../../scripts/commentary_fixture.cjs');
const base='http://127.0.0.1:8765';
(async()=>{
 const browser=await chromium.launch({headless:true});
 try {
  const source=await fs.readFile('original-match-detail.js','utf8');
  const {nativeGoalWinner,nativeGoalBadges}=new Function(source.slice(source.indexOf('function nativeGoalWinner('),source.indexOf('function nativeGoalNameAttr('))+';return {nativeGoalWinner,nativeGoalBadges}')();
  const g1={teamAbbrev:'DAL',awayScore:1,homeScore:0},g2={teamAbbrev:'DAL',awayScore:2,homeScore:0},g3={teamAbbrev:'BOS',awayScore:2,homeScore:1};
  const decision={gameState:'FINAL',periodDescriptor:{periodType:'REG'},awayTeam:{abbrev:'DAL',score:2},homeTeam:{abbrev:'BOS',score:1},summary:{scoring:[{periodDescriptor:{number:1,periodType:'REG'},goals:[g1,g2,g3]}]}};
  assert.equal(nativeGoalWinner(decision),g2);
  assert.equal(nativeGoalWinner({...decision,gameState:'LIVE'}),null);
  assert.equal(nativeGoalWinner({...decision,periodDescriptor:{periodType:'SO'}}),null);
  assert.equal(nativeGoalWinner({...decision,summary:{scoring:[{periodDescriptor:{number:1,periodType:'REG'},goals:[g1,g3]}]}}),null);
  assert.deepEqual(nativeGoalBadges({strength:'pp',goalModifier:'empty-net'},false,true).map(x=>x.label),['PP','EN','VÍTĚZNÝ GÓL']);
  assert.deepEqual(nativeGoalBadges({strength:'sh'},false,false).map(x=>x.label),['SH']);
  assert.deepEqual(nativeGoalBadges({},false,false),[]);
  assert.deepEqual(nativeGoalBadges({strength:'pp'},true,false).map(x=>x.label),['NÁJEZD']);
  const basic=JSON.parse(await fs.readFile('data/nhl.json','utf8'));
  const fixed=new Date(Date.parse(basic.updatedAt)+60000);
  const day=fixed.toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'});
  const id=2026020999;
  const away={id:1,abbrev:'DAL',score:2,sog:24};
  const home={id:2,abbrev:'BOS',score:1,sog:20};
  // Deliberately shuffled official ranks; names and statistics are test fixtures.
  const threeStars=[
   {star:3,playerId:30,teamAbbrev:'BOS',name:{default:'Jeremy Swayman'},position:'G',savePctg:.917},
   {star:1,playerId:10,teamAbbrev:'DAL',name:{default:'J. Robertson'},position:'L',goals:1,assists:1,points:2},
   {star:2,playerId:20,teamAbbrev:'BOS',firstName:{default:'Pavel'},lastName:{default:'Zacha'},position:'C',goals:1}
  ];
  const fixture={id,season:20262027,gameType:2,gameState:'FINAL',gameDate:day,startTimeUTC:fixed.toISOString(),awayTeam:away,homeTeam:home,periodDescriptor:{number:3,periodType:'REG'},clock:{timeRemaining:'00:00'},summary:{threeStars,scoring:[{periodDescriptor:{number:1,periodType:'REG'},goals:[{eventId:208,playerId:10,name:{default:'J. Robertson'},teamAbbrev:'DAL',timeInPeriod:'02:10',awayScore:1,homeScore:0,strength:'pp',assists:[{playerId:11,name:{default:'T. Seguin'}}],highlightClip:111,highlightClipSharingUrl:'https://www.nhl.com/video/native-preview-test'}]}]}};
  const pbp=game([
    play(208,'goal','02:10',{eventOwnerTeamId:1,scoringPlayerId:10,awayScore:1,homeScore:0}),
    play(210,'shot-on-goal','05:12',{eventOwnerTeamId:2,shootingPlayerId:20},{number:2}),
    play(211,'penalty','06:15',{eventOwnerTeamId:2,duration:2,descKey:'too-many-men-on-the-ice'},{number:2})
  ],{gameState:'FINAL',awayTeam:away,homeTeam:home});
  pbp.rosterSpots.push({playerId:11,teamId:1,firstName:{default:'Tyler'},lastName:{default:'Seguin'}});
  const box={...fixture,playerByGameStats:{awayTeam:{forwards:[{playerId:10,name:{default:'Jason Robertson'},position:'L',goals:1,points:1,sog:4,toi:'18:20'}],defense:[],goalies:[]},homeTeam:{forwards:[{playerId:20,name:{default:'Pavel Zacha'},position:'C',goals:1,points:1,sog:2,toi:'17:10'}],defense:[],goalies:[{playerId:30,name:{default:'Jeremy Swayman'},position:'G',starter:true,saves:22,shotsAgainst:24,goalsAgainst:2,toi:'60:00'}]}}};
  await fs.mkdir('original-game-center-screenshots',{recursive:true});
  for(const width of [360,390,430,768,1280]){
   const page=await browser.newPage({...(width===390?devices['Pixel 7']:{}),viewport:{width,height:844},deviceScaleFactor:1});
   const errors=[],documents=[],requests=[],stateFixtures=new Map();
   page.on('pageerror',error=>errors.push(error.message));
   page.on('request',req=>{if(req.isNavigationRequest()&&req.resourceType()==='document')documents.push(req.url())});
   try{
    await page.clock.setFixedTime(fixed);
    await page.addInitScript(()=>{
     const set=window.setInterval.bind(window),clear=window.clearInterval.bind(window);
     const intervals=new Map();
     const callbacks=new Map();
     window.matchIntervals=intervals;
     window.tickMatchInterval=delay=>callbacks.get([...intervals].find(([,value])=>value===delay)?.[0])?.();
     window.setInterval=(callback,delay,...args)=>{
      const handle=set(callback,delay,...args);
      if(new Error().stack.includes('original-match-detail.js')||new Error().stack.includes('video/live-refresh.js')){
       intervals.set(handle,delay);
       callbacks.set(handle,()=>callback(...args));
      }
      return handle;
     };
     window.clearInterval=handle=>{intervals.delete(handle);callbacks.delete(handle);return clear(handle)};
    });
    await page.route('https://**/*',r=>{
     const u=new URL(r.request().url());
     if(u.hostname==='assets.nhle.com'&&u.pathname==='/mugs/nhl/20262027/DAL/10.png'){
      return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><circle cx="25" cy="25" r="20" fill="white"/></svg>'});
     }
     if(u.hostname==='assets.nhle.com'&&/^\/logos\/nhl\/svg\/[A-Z]{3}_(dark|light)\.svg$/.test(u.pathname)){
      return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="35" fill="white"/></svg>'});
     }
     if(u.pathname.endsWith('/functions/v1/nhl-feed')){
      const kind=u.searchParams.get('kind');requests.push(kind);
      const scenario=stateFixtures.get(Number(u.searchParams.get('id')));
      const data=kind==='game'?(scenario?.landing||fixture):kind==='boxscore'?(scenario?.box||box):kind==='playbyplay'?(scenario?.pbp||pbp):kind==='score'?{games:[fixture]}:{data:[],games:[],standings:[]};
      return r.fulfill({json:data});
     }
     return r.abort();
    });
    const scheduled={...fixture,id:id+1,gameState:'FUT',clock:undefined,awayTeam:{...away,score:null},homeTeam:{...home,score:null}};
    const live={...fixture,id:id+2,gameState:'LIVE',period:2,clock:undefined};
    const projectionStamp=new Date(fixed.getTime()-7200000).toISOString();
    const projectionTeam={publishedAt:projectionStamp,forwards:[['Jamie Benn','Roope Hintz','Jason Robertson']],defense:[['Miro Heiskanen','Thomas Harley']],powerplay:[['Jamie Benn','Roope Hintz','Jason Robertson','Miro Heiskanen','Thomas Harley']],penaltykill:[['Jamie Benn','Roope Hintz','Miro Heiskanen','Thomas Harley']],goalies:[],source:'https://www.nhl.com/news/example',scratched:'None'};
    const projectionTeams={stars:projectionTeam,bruins:{...projectionTeam,forwards:[['Pavel Zacha','Morgan Geekie','Charlie Coyle']]}};
    const projectionEvidence=Object.fromEntries(Object.keys(projectionTeams).map(k=>[k,{publishedAt:projectionStamp,publicationProvenance:'validated_this_import',rosterValidatedThisImport:true}]));
    await page.route(/\/(lineups\.json|lineup_core_report\.json|lineups_verified_snapshot\.json|lineups_archive\.json|lineups_source_diagnostics\.json|lineups_changes\.json|nhl_rosters\.json)(\?|$)/,r=>{
     const file=new URL(r.request().url()).pathname.split('/').pop();
     return r.fulfill({json:file==='lineups.json'?{fetchedAt:projectionStamp,rosterValidated:true,teams:projectionTeams}:file==='lineup_core_report.json'?{teams:projectionEvidence}:{teams:{}}});
    });
    await page.route('**/data/nhl.json',r=>r.fulfill({json:{...basic,scores:{[day]:[fixture,scheduled,live]}}}));
    await page.goto(base+'/index.html#games');
    const card=page.locator('[data-match-id="'+id+'"]').first();
    await card.waitFor({timeout:15000});
    // UI 01A: final scoreboard layout, filters and full-card hit area.
    const scoreboard=card.locator('..');
    assert.equal(await scoreboard.locator('.game-team').count(),2);
    assert.equal(await scoreboard.locator('.big-score').innerText(),'2 : 1');
    assert.equal(await scoreboard.locator('.match-info').innerText(),'UKONČENO');
    const geometry=await scoreboard.evaluate(el=>{
      const r=el.getBoundingClientRect(), left=el.querySelector('.game-away').getBoundingClientRect(), middle=el.querySelector('.game-result').getBoundingClientRect(), right=el.querySelector('.game-home').getBoundingClientRect();
      return {height:r.height,aligned:left.right<=middle.left+1&&middle.right<=right.left+1,overflow:document.documentElement.scrollWidth>innerWidth+2,hit:document.elementFromPoint(r.left+r.width/2,r.top+20)?.closest('[data-match-id]')?.dataset.matchId};
    });
    assert.ok(geometry.height<=155,'polished scoreboard height: '+geometry.height);
    const polish=await scoreboard.evaluate(el=>{
      const img=el.querySelector('.game-away img'), button=el.querySelector('.mc-open'), header=document.querySelector('.games-calendar h2');
      const controls=[...document.querySelectorAll('.games-calendar .control-line button,.games-calendar .date-rail button,.games-calendar .filters button')];
      const logoWidth=img.getBoundingClientRect().width;
      const formerWidth=Math.min(88,Math.max(54,innerWidth*.21));
      return {logoWidth,formerWidth,footerHeight:button.getBoundingClientRect().height,controlMin:Math.min(...controls.map(b=>b.getBoundingClientRect().height)),heading:header.textContent,icon:getComputedStyle(header,'::before').maskImage};
    });
    assert.ok(polish.logoWidth>=polish.formerWidth*1.15,'visible logo box must grow');
    assert.ok(polish.footerHeight<=40,'compact detail row');
    assert.ok(polish.controlMin>=40,'calendar touch controls must remain usable');
    assert.equal(polish.heading,'Kalendář zápasů');
    assert.ok(polish.icon.includes('data:image/svg+xml'),'calendar vector icon');
    console.log('UI 01B scoreboard geometry',JSON.stringify({width,height:geometry.height,...polish,icon:undefined}));
    assert.ok(geometry.aligned&&!geometry.overflow,'scoreboard must fit three columns without horizontal overflow');
    assert.equal(geometry.hit,String(id),'upper card must open original detail');
    assert.ok(await page.locator('.games-calendar input[type=date]').isVisible());
    await page.locator('.games-calendar [data-filter=wait]').click();
    const scheduledCard=page.locator('.compact-scoreboard').filter({has:page.locator('[data-match-id="'+(id+1)+'"]')});
    await scheduledCard.waitFor();
    assert.match(await scheduledCard.locator('.big-score').innerText(),/^\d{2}:\d{2}$/);
    assert.equal(await scheduledCard.locator('.match-info').innerText(),'NAPLÁNOVÁNO');
    assert.equal(await page.locator('.compact-scoreboard').count(),1);
    await page.locator('.games-calendar [data-filter=live]').click();
    const liveCard=page.locator('.compact-scoreboard[data-live="true"]');
    await liveCard.waitFor();
    assert.equal(await liveCard.locator('.big-score').innerText(),'2 : 1');
    assert.equal(await liveCard.locator('.match-info').innerText(),'ŽIVĚ · 2. třetina');
    assert.equal(await page.locator('.compact-scoreboard').count(),1);
    await page.locator('.games-calendar [data-filter=done]').click();
    await card.waitFor();
    await page.locator('.games-calendar [data-filter=all]').click();
    await card.waitFor();
    await page.screenshot({path:'original-game-center-screenshots/'+width+'-compact-scoreboard.png',animations:'disabled'});
    const label=await card.innerText();
    let overlappingAssets=false;
    if(width===360){
     let notifyNavigation;
     const navigationRequested=new Promise(resolve=>{notifyNavigation=resolve});
     await page.route(/\/original-match-detail-helpers\.js(?:\?|$)/,async route=>{
      let timeout;
      try{await Promise.race([navigationRequested.then(()=>{overlappingAssets=true}),new Promise(resolve=>{timeout=setTimeout(resolve,5000)})]);}
      finally{clearTimeout(timeout)}
      await route.continue();
     });
     await page.route(/\/original-match-detail-navigation\.js(?:\?|$)/,route=>{
      notifyNavigation();return route.continue();
     });
    }
    if(width===390){
     let failed=false;
     await page.route(/\/original-match-detail\.js(?:\?|$)/,route=>{
      if(!failed){failed=true;return route.abort('failed')}
      return route.continue();
     });
     await card.click();
     await page.locator('#native-match-open-error').waitFor({state:'visible'});
     assert.equal(failed,true,'test must simulate an actual asset failure');
     assert.equal(await page.locator('#liveArena').count(),1,'failed initialization must not duplicate modal');
     assert.equal(await page.locator('#liveArena').isVisible(),false);
    }
    const firstStarted=performance.now(),firstRequests=requests.length;
    await card.click();
    const modal=page.locator('#liveArena');
    await modal.locator('.match-broadcast-score').waitFor({timeout:15000});
    assert.deepEqual(await modal.locator('.match-broadcast-score .arenateam img').evaluateAll(els=>els.map(el=>el.getAttribute('src'))),['https://assets.nhle.com/logos/nhl/svg/DAL_dark.svg','https://assets.nhle.com/logos/nhl/svg/BOS_dark.svg']);
    console.log('GAME CENTER open measurement',JSON.stringify({width,mode:width===390?'retry':'cold',ms:Math.round(performance.now()-firstStarted),feedRequestsUntilScore:requests.length-firstRequests}));
    if(width===360)assert.ok(overlappingAssets,'independent script requests must overlap');
    for(const selector of ['#arenaBody','.match-broadcast-score','.ux-goal-center-action','.ux-goal-center-recaps','#matchTeamStats']){
     assert.ok(await modal.locator(selector).evaluate(el=>getComputedStyle(el).backgroundImage.includes('stadium-ice.webp')),'native game center shares ice: '+selector);
    }
    if(width<=699)assert.equal(await modal.evaluate(el=>getComputedStyle(el).backdropFilter),'none','mobile detail avoids blur');
    assert.equal(await modal.locator('#arenaBody').getAttribute('data-game-phase'),'final');
    assert.equal(await modal.locator('.match-tab svg').count(),9,'each existing navigation control gets a vector icon');
    assert.equal(await modal.locator('.arenatop').evaluate(el=>getComputedStyle(el).position),'sticky');
    assert.ok(await modal.locator('#premiumFinalPlayers').isVisible());
    const stars=modal.locator('#matchOfficialStars');
    await stars.waitFor({state:'visible'});
    assert.deepEqual(await stars.locator('[data-star-rank]').evaluateAll(els=>els.map(el=>el.dataset.starRank)),['1','2','3']);
    await stars.getByText('Jason Robertson',{exact:true}).waitFor();
    assert.deepEqual(await stars.locator('.official-star strong').allTextContents(),['Jason Robertson','Pavel Zacha','Jeremy Swayman']);
    assert.equal(await modal.locator('.arena-clock').count(),0,'finished game has no misleading decision clock');
    assert.ok(await stars.evaluate(el=>getComputedStyle(el).backgroundImage.includes('stadium-ice.webp')),'stars share ice texture');
    const colors=await modal.locator('#arenaBody').evaluate(el=>[el.style.getPropertyValue('--overview-away'),el.style.getPropertyValue('--overview-home')]);
    assert.deepEqual(colors,['#006847','#ffb81c']);
    assert.match(await stars.innerText(),/Úspěšnost 91\.7 %/);
    assert.ok(await stars.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'official stars must fit '+width+'px');
    await stars.screenshot({path:'original-game-center-screenshots/'+width+'-official-stars.png',animations:'disabled'});
    // GAME CENTER 03: verify real overview markup after asynchronous boxscore rendering.
    const comparison=modal.locator('#matchTeamStats .statcompare').first();
    await comparison.waitFor({state:'visible',timeout:15000});
    const statsGeometry=await comparison.evaluate(el=>{
      const head=el.querySelector('.statcompare-head'),track=el.querySelector('.statcompare-track');
      const [a,label,b]=[...head.children].map(c=>c.getBoundingClientRect());
      const t=track.getBoundingClientRect();
      return {grid:getComputedStyle(head).display,aligned:a.right<=label.left+1&&label.right<=b.left+1,
        trackHeight:t.height,trackWidth:t.width,barWidth:[...track.children].reduce((n,c)=>n+c.getBoundingClientRect().width,0)};
    });
    assert.equal(statsGeometry.grid,'grid');
    assert.ok(statsGeometry.aligned,'team values must not overlap labels at '+width+'px');
    assert.ok(statsGeometry.trackHeight>=6&&statsGeometry.trackWidth>100&&statsGeometry.barWidth>0,'comparison bars visible at '+width+'px');
    const period=modal.locator('#matchPeriodScores .periodscoreline').first();
    await period.waitFor({state:'visible'});
    assert.ok(await period.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length===el.children.length),'period table must not contain a phantom column');
    await modal.locator('#matchTeamStats').screenshot({path:'original-game-center-screenshots/'+width+'-overview-team-stats.png',animations:'disabled'});
    await modal.locator('#arenaBody').evaluate(el=>{el.scrollTop=el.scrollHeight});
    assert.ok(await modal.locator('#closeArena').evaluate(el=>{const box=el.getBoundingClientRect();const host=document.getElementById('arenaBody').getBoundingClientRect();return box.top>=host.top-1&&box.bottom<=host.bottom+1}),'close remains visible on scroll');
    await modal.locator('#arenaBody').evaluate(el=>{el.scrollTop=0});
    assert.equal(await modal.count(),1);
    assert.equal(await page.locator('iframe').count(),0);
    assert.equal(await page.locator('#native-match-open-error').count(),0);
    if(width===390){
     for(const file of ['original-match-detail-helpers.js','original-match-detail-navigation.js','original-match-detail.js']){
      assert.equal(await page.locator('script[src^="'+file+'?"]').count(),1,'retry must not duplicate '+file);
     }
    }
    assert.equal(await page.locator('.match-center').count(),0,'duplicate modal must be absent');
    assert.match(await modal.locator('.arenascore').innerText(),/DAL[\s\S]*2\s*:\s*1[\s\S]*BOS/);
    assert.equal(await card.innerText(),label,'legacy detail may not rewrite native card label');
    assert.equal(await page.evaluate(()=>history.state?.bangerModal),true);
    assert.equal(documents.length,1,'original detail must not navigate to classic.html');
    assert.equal(await modal.locator('.ux-match-summary').evaluate(el=>getComputedStyle(el).display),'grid');
    assert.equal(await modal.locator('.ux-match-fact small').first().evaluate(el=>getComputedStyle(el).display),'block');
    assert.equal(await modal.locator('.ux-goal-center').evaluate(el=>getComputedStyle(el).display),'grid');
    assert.equal(await modal.locator('.ux-goal-center-action').evaluate(el=>getComputedStyle(el).flexDirection),'column');
    for(const name of ['overview','timeline','goals','actual-lineups','lineups','players','penalties','commentary']){
     const tab=modal.locator('[data-match-tab="'+name+'"]');
     if(!await tab.isVisible())await modal.locator('#matchMoreToggle').click();
     await tab.click();
     assert.equal(await tab.getAttribute('aria-selected'),'true');
     await modal.locator('[data-match-pane="'+name+'"]').waitFor({state:'visible'});
     assert.equal(await modal.locator('#arenaBody').evaluate(el=>el.scrollWidth<=el.clientWidth+2),true,'overflow in '+name+' at '+width+'px');
     if(name==='actual-lineups'){
      const lineup=modal.locator('#actualLineups');
      await lineup.locator('.native-lineup-roster').first().waitFor();
      assert.equal(await lineup.locator('.native-lineup-roster').count(),2);
      assert.equal(await lineup.locator('.native-lineup-player').count(),3);
      assert.equal(await lineup.getByText('Jason Robertson',{exact:true}).count(),1);
      assert.equal(await lineup.locator('.native-lineup-roster').first().evaluate(el=>el.style.getPropertyValue('--lineup-club')),'#006847');
      assert.ok(await lineup.locator('.native-lineup-player').evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth+1)),'roster fits '+width+'px');
      const modes=modal.locator('[data-lineup-mode]');
      for(const mode of ['pp','pk']){
       await modal.locator('[data-lineup-mode="'+mode+'"]').click();
       assert.equal(await lineup.locator('.native-lineup-roster').count(),0);
       assert.match(await lineup.innerText(),mode==='pp'?/PP1 \/ PP2 není potvrzené/:/PK1 \/ PK2 není potvrzené/);
       assert.equal(await modes.filter({hasText:mode==='pp'?'Přesilovky':'Oslabení'}).getAttribute('aria-pressed'),'true');
      }
      await modal.locator('[data-lineup-mode="even"]').click();
      await lineup.locator('.native-lineup-roster').first().waitFor();
      const grouped=await page.evaluate(()=>{
       const a={playerId:1},b={playerId:2},c={playerId:3};
       return window.BangerGameLineups.groupObservations([{clock:'1/00:00',skaters:[a,b]},{clock:'2/02:00',skaters:[b,a]},{clock:'3/03:00',skaters:[a,c]}]).map(g=>g.clocks);
      });
      assert.deepEqual(grouped,[['1/00:00','2/02:00'],['3/03:00']]);
     }
     if(name==='lineups'){
      const projection=modal.locator('#lineupProjection');
      await projection.locator('.native-projection-warning').waitFor();
      assert.match(await projection.locator('.native-projection-warning').innerText(),/nikoli historicky doložená/);
      const team=projection.locator('.native-projection-team').filter({has:page.locator('.native-projection-logo[src*="DAL_dark.svg"]')});
      const formation=team.locator('details.lineup-formation').first();
      await formation.waitFor();
      assert.equal(await formation.locator('.native-projection-name').count(),3);
      assert.equal(await team.locator('.native-projection-special').count(),2);
      assert.ok(await formation.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'projection fits '+width+'px');
      await formation.locator('summary').click();
      assert.equal(await formation.locator('.match-lineup-rink').isVisible(),true);
      assert.equal(await formation.locator('[data-lineup-player]').count(),3);
      await formation.locator('summary').click();
      const history=projection.locator('details').filter({has:page.locator('summary',{hasText:'Historie zdrojů projekcí'})}).first();
      await history.locator('summary').first().click();
      assert.match(await history.innerText(),/čas vydání neznámý/);
      assert.doesNotMatch(await projection.textContent(),/Mimo sestavu: None/);
     }
     if(name==='timeline'){
      const timeline=modal.locator('#bangerGameTimeline');
      const periods=timeline.locator('.native-timeline-period');
      await periods.first().waitFor();
      assert.equal(await periods.count(),2);
      assert.match(await periods.first().locator('h4').innerText(),/2\. třetina/);
      assert.match(await periods.last().locator('h4').innerText(),/1\. třetina/);
      assert.equal(await timeline.locator('.native-timeline-score').innerText(),'1 : 0');
      assert.match(await timeline.locator('[data-event-kind="penalty"]').innerText(),/Trest hráčské lavice/);
      for(const [filter,kinds] of [['goal',['goal']],['penalty',['penalty']],['shot',['shot-on-goal']],['key',['penalty','goal']]]){
       await timeline.locator('[data-timeline-filter="'+filter+'"]').click();
       assert.deepEqual(await timeline.locator('.native-timeline-event').evaluateAll(nodes=>nodes.map(el=>el.dataset.eventKind)),kinds);
       assert.equal(await timeline.locator('[data-timeline-filter="'+filter+'"]').getAttribute('aria-pressed'),'true');
      }
      await timeline.locator('[data-timeline-filter="all"]').click();
      assert.equal(await timeline.locator('.native-timeline-event').count(),3);
      // GAME CENTER 08B: ensure actual computed gradients differ by club,
      // and the goal receives a stronger tint than ordinary events.
      const tints=await timeline.locator('.native-timeline-event').evaluateAll(nodes=>nodes.map(el=>({kind:el.dataset.eventKind,club:el.style.getPropertyValue('--timeline-club'),background:getComputedStyle(el).backgroundImage})));
      assert.ok(tints.every(t=>t.background.startsWith('linear-gradient(90deg')),'native club tint must render at '+width+'px');
      assert.notEqual(tints.find(t=>t.kind==='goal').background,tints.find(t=>t.kind==='shot-on-goal').background);
      assert.equal(new Set(tints.map(t=>t.background)).size,3);
      assert.notEqual(tints.find(t=>t.kind==='goal').club,tints.find(t=>t.kind==='shot-on-goal').club);
      assert.ok(await timeline.locator('.native-timeline-event').evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth+1)),'event cards fit '+width+'px');
     }
     await page.screenshot({path:'original-game-center-screenshots/'+name+'-'+width+'.png'});
    }
    await modal.locator('#matchMoreToggle').click();
    await modal.locator('[data-match-tab="players"]').click();
    await modal.locator('#boxscoreContent').getByText('Jason Robertson',{exact:true}).first().waitFor();
    await modal.locator('[data-box-team="1"]').click();
    await modal.locator('[data-box-team-panel="1"]').getByText('Pavel Zacha',{exact:true}).first().waitFor();
    await modal.locator('[data-box-team-panel="1"] [data-stat-tab="physical"]').first().click();
    assert.equal(await modal.locator('[data-box-team-panel="1"] [data-stat-tab="physical"]').first().getAttribute('aria-pressed'),'true');
    await modal.locator('[data-match-tab="goals"]').click();
    const link=modal.locator('[data-match-pane="goals"] .goal-video-link a');
    assert.equal(await link.count(),1);
    assert.equal(await link.getAttribute('href'),'https://www.nhl.com/video/native-preview-test');
    {
    const goal=modal.locator('#matchGoalEvents .native-goal-card');
    assert.equal(await goal.count(),1);
    assert.equal(await goal.locator('.native-goal-score').innerText(),'1 : 0');
    await goal.getByText('Jason Robertson',{exact:true}).waitFor();
    assert.equal(await goal.locator('.native-goal-person b').innerText(),'Jason Robertson');
    assert.equal(await goal.locator('.native-goal-team').innerText(),'DAL');
    await goal.getByText('Tyler Seguin',{exact:true}).waitFor();
    assert.equal(await goal.locator('.native-goal-person small').innerText(),'Asistence: Tyler Seguin');
    assert.equal(await goal.locator('.native-goal-tag').innerText(),'PP');
    assert.equal(await goal.locator('.native-goal-winner').count(),0);
    assert.match(await modal.locator('#matchGoalEvents .periodtitle').innerText(),/1 gól$/);
    const photo=goal.locator('img[data-goal-portrait]');
    assert.equal(await photo.getAttribute('src'),'https://assets.nhle.com/mugs/nhl/20262027/DAL/10.png');
    await photo.scrollIntoViewIfNeeded();
    await page.waitForFunction(()=>document.querySelector('#matchGoalEvents img[data-goal-portrait]')?.naturalWidth>0);
    const goalGeometry=await goal.evaluate(el=>{
      const [face,person,score]=[...el.querySelector('.native-goal-main').children].map(n=>n.getBoundingClientRect());
      const btn=el.querySelector('.goal-video-link a').getBoundingClientRect();
      return face.right<=person.left+1&&person.right<=score.left+1&&btn.height>=44&&el.scrollWidth<=el.clientWidth+1;
    });
    assert.ok(goalGeometry,'goal card fits '+width+'px');
    await goal.screenshot({path:'original-game-center-screenshots/'+width+'-goal-card.png'});
    await photo.dispatchEvent('error');
    assert.equal(await photo.isVisible(),false,'failed portrait has neutral fallback');
    assert.equal(await link.getAttribute('href'),'https://www.nhl.com/video/native-preview-test');
    }
    assert.equal(await modal.locator('#arenaBody').evaluate(el=>el.scrollWidth<=el.clientWidth+2),true,'detail must fit its viewport');
    assert.ok(requests.includes('game')&&requests.includes('boxscore')&&requests.includes('playbyplay'),'all original data paths must be exercised');
    await page.screenshot({path:'original-game-center-screenshots/detail-'+width+'.png'});
    await modal.locator('#closeArena').click();
    await modal.waitFor({state:'hidden'});
    await page.waitForFunction(()=>!history.state?.bangerModal);
    const warmStarted=performance.now(),warmRequests=requests.length;
    await card.click();
    await modal.locator('.match-broadcast-score').waitFor();
    console.log('GAME CENTER open measurement',JSON.stringify({width,mode:'warm',ms:Math.round(performance.now()-warmStarted),feedRequestsUntilScore:requests.length-warmRequests}));
    await page.goBack();
    await modal.waitFor({state:'hidden'});
    assert.equal(new URL(page.url()).hash,'#games');
    assert.equal(await page.evaluate(()=>document.body.classList.contains('ux-arena-open')),false);
    assert.equal(await page.evaluate(()=>window.matchIntervals.size),0,'Back must release match polling');
    await card.click();
    await modal.locator('.match-broadcast-score').waitFor();
    await page.keyboard.press('Escape');
    await modal.waitFor({state:'hidden'});
    await page.waitForFunction(()=>!history.state?.bangerModal);
    assert.equal(new URL(page.url()).hash,'#games');
    if(width===390){
     // Distinct IDs avoid reusing cached responses from a different game state.
     const cases=[
      ['FUT','REG','PLÁNOVÁNO'],['PRE','REG','PŘED ZÁPASEM'],
      ['LIVE','REG','ŽIVĚ'],['CRIT','OT','ŽIVĚ'],
      ['FINAL','OT','KONEC PO PRODLOUŽENÍ'],['OFF','SO','KONEC PO NÁJEZDECH']
     ];
     for(const [index,[gameState,periodType,expected]] of cases.entries()){
      const matchId=id+index+1;
      const periodDescriptor={number:periodType==='REG'?2:periodType==='OT'?4:5,periodType};
      const pre=['FUT','PRE'].includes(gameState);
      const currentAway={...away,score:pre?undefined:2};
      const currentHome={...home,score:pre?undefined:1};
      const landing={...fixture,id:matchId,gameState,periodDescriptor,clock:{timeRemaining:'12:00'},awayTeam:currentAway,homeTeam:currentHome,summary:pre?{}:gameState==='OFF'?{scoring:fixture.summary.scoring}:fixture.summary};
      const scenario={landing,box:{...box,...landing,playerByGameStats:pre?{}:box.playerByGameStats},pbp:{...pbp,id:matchId,gameState,periodDescriptor,clock:{timeRemaining:'12:00'},awayTeam:currentAway,homeTeam:currentHome,plays:pre?[]:pbp.plays}};
      if(gameState==='FINAL')scenario.pbp={...scenario.pbp,rosterSpots:scenario.pbp.rosterSpots.map(p=>p.playerId===10?{...p,teamId:2}:p)};
      stateFixtures.set(matchId,scenario);
      await page.evaluate(id=>window.BangerNativeOriginalDetail.open(id),matchId);
      await modal.locator('.match-broadcast-score').waitFor();
      assert.ok((await modal.locator('.arena-state').innerText()).includes(expected),gameState+' status');
      assert.equal(await modal.locator('.match-pregame-center').count(),pre?1:0);
      if(pre||['LIVE','CRIT'].includes(gameState))assert.equal(await modal.locator('#matchOfficialStars').count(),0,'no pregame or provisional awards');
      if(gameState==='FINAL'){await modal.locator('#matchOfficialStars').getByText('J. Robertson',{exact:true}).waitFor();assert.equal(await modal.locator('.arena-clock').count(),0)}
      if(gameState==='OFF'){assert.match(await modal.locator('#matchOfficialStars').innerText(),/zatím není dostupný/);assert.equal(await modal.locator('[data-star-rank]').count(),0)}
      if(pre){
       assert.equal(await modal.locator('#arenaBody').getAttribute('data-game-phase'),'pregame');
       assert.deepEqual(await modal.locator('.match-tabs > [data-match-tab]').evaluateAll(els=>els.map(el=>el.dataset.matchTab)),['overview','lineups','actual-lineups','timeline','goals']);
       await modal.locator('#matchPregameGoalies .pregame-goalie-profile').first().waitFor();
       assert.equal(await modal.locator('#matchTeamStats').isVisible(),false,'pregame hides unavailable stats');
       assert.equal(await modal.locator('#matchTeamStatsTitle').isVisible(),false);
       assert.equal(await modal.locator('.ux-goal-center').isVisible(),false,'pregame hides unavailable video');
       assert.equal(await modal.locator('[data-match-tab="goals"]').isVisible(),true,'goals tab stays accessible');
       assert.equal(await modal.locator('#matchPregameGoalies .pregame-goalie-profile').count(),2);
       // A controlled source observation verifies the native rendering, not real starters.
       if(gameState==='FUT'){
        const report=await page.evaluate(async game=>{
         const now=Date.now(),start=new Date(now+7200000).toISOString(),checked=new Date(now-2400000).toISOString();
         const fixture={...game,startTimeUTC:start},team=fixture.awayTeam.abbrev,opponent=fixture.homeTeam.abbrev;
         const source='https://www.rotowire.com/hockey/starting-goalies.php',name='Test Goalie',id=8470001;
         const row={gameId:fixture.id,team,opponent,date:fixture.gameDate,goalie:name,goalieId:id,status:'confirmed',source,startTimeUTC:start,confirmationBasis:'explicit_pregame_report',confirmationEvidence:'fixture'};
         const files={'rotowire_goalies_diagnostic.json':{checkedAt:checked,source,matches:[row]},'rotowire_goalies.json':{updatedAt:checked,games:[row]},'nhl_rosters.json':{teams:{[team]:{abbrev:team,goalies:[name],playerIds:{[name]:id}}}},'starting_goalies.json':{conflicts:[]}};
         const root=document.createElement('div');root.id='matchPregameGoalies';document.getElementById('arenaBody').appendChild(root);
         try{await loadFanGoaliePanel(fixture,root,async path=>files[path],now,[team,opponent]);const card=root.firstElementChild;return {status:card.dataset.observation,text:card.textContent,face:card.querySelector('.pregame-goalie-face')?.src,fit:getComputedStyle(card.querySelector('.pregame-goalie-face')).objectFit,empty:root.lastElementChild.textContent}}finally{root.remove()}
        },landing);
        assert.equal(report.fit,'contain','compact goalie portrait must not crop the original image');assert.equal(report.status,'stale');assert.match(report.text,/Aktuální start není ověřen/);assert.match(report.text,/Test Goalie/);assert.match(report.face,/8470001\.png$/);assert.match(report.empty,/Žádný ověřitelný údaj/);
       }
       assert.match(await modal.locator('.match-pregame-center').innerText(),/Projekce nejsou potvrzené soupisky/);
       assert.ok(await modal.locator('.match-pregame-center').evaluate(el=>getComputedStyle(el).backgroundImage.includes('stadium-ice.webp')),'pregame shares ice background');
       await page.screenshot({path:'original-game-center-screenshots/pregame-ice-'+gameState+'.png'});
       await modal.locator('#matchPregameProjection').click();
       assert.equal(await modal.locator('[data-match-tab="lineups"]').getAttribute('aria-selected'),'true');
      }else{
       assert.equal(await modal.locator('.arenanum').innerText(),'2 : 1');
      }
      if(gameState==='PRE'){
       scenario.pbp={...scenario.pbp,gameState:'LIVE',awayTeam:{...away,score:0,sog:1},homeTeam:{...home,score:0,sog:0},clock:{timeRemaining:'19:52'}};
       await page.waitForFunction(()=>document.querySelector('#liveArena .arena-state')?.textContent.endsWith('ŽIVĚ'),null,{timeout:15000});
       assert.equal(await modal.locator('.match-pregame-center').count(),0,'pregame view must yield to live detail');
       assert.equal(await modal.locator('#arenaBody').getAttribute('data-game-phase'),'live');
       assert.equal(await modal.locator('.ux-goal-center').isVisible(),true,'live restores goal center');
       assert.notEqual(await modal.locator('#matchTeamStats').evaluate(el=>getComputedStyle(el).display),'none','live restores statistics');
       assert.equal(await modal.locator('.match-tabs > [data-match-tab]').nth(1).getAttribute('data-match-tab'),'timeline');
       assert.equal(await modal.locator('[data-match-tab="lineups"]').getAttribute('aria-selected'),'true','transition must keep selected tab');
       assert.equal(await modal.locator('.arenanum').innerText(),'0 : 0');
      }
      if(gameState==='LIVE'){
       assert.deepEqual(await page.evaluate(()=>[...window.matchIntervals.values()].sort((a,b)=>a-b)),[8000,45000]);
       // A changed official play-by-play response must update the visible score
       // on the existing automatic poll, with no second modal or reload.
       scenario.pbp={...scenario.pbp,awayTeam:{...currentAway,score:3,sog:25},clock:{timeRemaining:'11:00',inIntermission:true},
        plays:[...scenario.pbp.plays,play(209,'penalty','09:00',{eventOwnerTeamId:1,duration:2})]};
       await page.waitForFunction(()=>document.querySelector('#liveArena .arenanum')?.textContent==='3 : 1',null,{timeout:15000});
       assert.match(await modal.locator('.arena-clock').innerText(),/Přestávka/);
       await modal.locator('[data-match-tab="timeline"]').click();
       await modal.locator('#bangerGameTimeline').getByText(/Trest ·/).first().waitFor();
       assert.equal(await modal.locator('.ux-match-fact').nth(1).locator('strong').innerText(),'25 : 20');
       scenario.pbp={...scenario.pbp,gameState:'FINAL',periodDescriptor:{number:4,periodType:'OT'}};
       scenario.landing={...scenario.landing,...scenario.pbp,summary:{
        threeStars,scoring:[{periodDescriptor:{number:4,periodType:'OT'},goals:[
         {eventId:220,name:{default:'Matt Duchene'},assists:[{name:{default:'Tyler Seguin'}}],
          teamAbbrev:'DAL',timeInPeriod:'03:12',awayScore:3,homeScore:1,
          highlightClip:220,highlightClipSharingUrl:'https://www.nhl.com/video/native-final-test'}
        ]}],
        penalties:[{periodDescriptor:{number:3,periodType:'REG'},penalties:[
         {committedByPlayer:{default:'Jason Robertson'},descKey:'tripping',duration:2,timeInPeriod:'09:00'}
        ]}]
       }};
       scenario.box={...scenario.box,gameState:'FINAL',playerByGameStats:{
        ...scenario.box.playerByGameStats,
        awayTeam:{...scenario.box.playerByGameStats.awayTeam,forwards:[{playerId:21,name:{default:'Matt Duchene'},position:'C',goals:2,sog:4,toi:'20:10'}]}
       }};
       await page.waitForFunction(()=>document.querySelector('#liveArena .arena-state')?.textContent==='KONEC PO PRODLOUŽENÍ',null,{timeout:15000});
       assert.equal(await modal.locator('.arena-state-live').count(),0);
       assert.equal(await modal.locator('.arenanum').innerText(),'3 : 1');
       assert.deepEqual(await page.evaluate(()=>[...window.matchIntervals.values()]),[45000],'final must stop the 8s live feed');
       await page.clock.setFixedTime(new Date(fixed.getTime()+46000));
       await page.evaluate(()=>window.tickMatchInterval(45000));
       await modal.locator('[data-match-tab="goals"]').click();
       await modal.locator('#matchGoalEvents').getByText('Asistence: Tyler Seguin').waitFor();
       assert.equal(await modal.locator('#matchGoalEvents a').getAttribute('href'),'https://www.nhl.com/video/native-final-test');
       await modal.locator('#matchPenalties').getByText(/Jason Robertson/).first().waitFor({state:'attached'});
       await modal.locator('#boxscoreContent').getByText('Matt Duchene',{exact:true}).first().waitFor({state:'attached'});
       assert.equal(await page.evaluate(()=>window.matchIntervals.size),0,'official final landing must stop the remaining poll');
       assert.deepEqual(await modal.locator('#matchOfficialStars [data-star-rank]').evaluateAll(els=>els.map(el=>el.dataset.starRank)),['1','2','3'],'awards appear when official landing becomes final');

      }
      await page.screenshot({path:'original-game-center-screenshots/state-'+gameState+'-'+periodType+'.png'});
      await modal.locator('#closeArena').click();
      await modal.waitFor({state:'hidden'});
      await page.waitForFunction(()=>!history.state?.bangerModal);
     }
     assert.equal(await page.evaluate(()=>window.matchIntervals.size),0,'closing the detail must stop both match intervals');
     console.log('Original native game state scenarios PASS: FUT, PRE to LIVE, intermission, live timeline, CRIT, FINAL OT, OFF SO and timer cleanup');
     // The official landing can carry a dark-blue TBL light-background asset.
     const crestId=id+31;
     const crestAway={...away,abbrev:'PIT',logo:'https://assets.nhle.com/logos/nhl/svg/PIT_light.svg'};
     const crestHome={...home,abbrev:'TBL',logo:'https://assets.nhle.com/logos/nhl/svg/TBL_light.svg'};
     const crestLanding={...fixture,id:crestId,gameState:'FUT',awayTeam:crestAway,homeTeam:crestHome,summary:{}};
     stateFixtures.set(crestId,{landing:crestLanding,box:{...box,...crestLanding},pbp:{...pbp,...crestLanding}});
     await page.evaluate(id=>window.BangerNativeOriginalDetail.open(id),crestId);
     const tampa=modal.locator('.match-broadcast-score .arenateam img').nth(1);
     await tampa.waitFor({state:'visible'});
     assert.equal(await tampa.getAttribute('src'),'https://assets.nhle.com/logos/nhl/svg/TBL_dark.svg');
     await page.waitForFunction(()=>document.querySelectorAll('.match-broadcast-score .arenateam img')[1]?.naturalWidth>0);
     await tampa.dispatchEvent('error');
     assert.equal(await tampa.getAttribute('src'),'https://assets.nhle.com/logos/nhl/svg/TBL_light.svg');
     assert.ok((await tampa.evaluate(el=>getComputedStyle(el).filter)).includes('drop-shadow'));
     await page.waitForFunction(()=>document.querySelectorAll('.match-broadcast-score .arenateam img')[1]?.naturalWidth>0);
     await tampa.dispatchEvent('error');
     assert.equal(await tampa.isVisible(),false,'unavailable logo must not obscure club abbreviation');
     assert.match(await modal.locator('.match-broadcast-score').innerText(),/TBL/);
     await modal.locator('#closeArena').click();
     await modal.waitFor({state:'hidden'});
     await page.waitForFunction(()=>!history.state?.bangerModal);
     const closedId=id+19;
     const closedURL=u=>u.pathname.endsWith('/functions/v1/nhl-feed')&&u.searchParams.get('kind')==='game'&&u.searchParams.get('id')===String(closedId);
     let releaseLanding, observeLanding;
     const landingGate=new Promise(resolve=>{releaseLanding=resolve});
     const observedLanding=new Promise(resolve=>{observeLanding=resolve});
     const pendingLanding=async route=>{observeLanding();await landingGate;await route.fulfill({json:{...fixture,id:closedId}})};
     await page.route(closedURL,pendingLanding);
     try{
      const opening=page.evaluate(matchId=>window.BangerNativeOriginalDetail.open(matchId),closedId);
      await Promise.race([observedLanding,new Promise((_,reject)=>setTimeout(()=>reject(Error('pending landing request missing')),10000))]);
      await modal.locator('#closeArena').click();
      releaseLanding();
      await opening;
      await modal.waitFor({state:'hidden'});
      await page.waitForFunction(()=>!history.state?.bangerModal);
      assert.equal(await page.evaluate(()=>window.matchIntervals.size),0,'late landing must not start polling');
     }finally{releaseLanding();await page.unroute(closedURL,pendingLanding)}

     const slowId=id+20, nextId=id+21;
     const slowLanding={...fixture,id:slowId,gameState:'LIVE',clock:{timeRemaining:'10:00'}};
     const nextLanding={...fixture,id:nextId,gameState:'LIVE',clock:{timeRemaining:'09:00'},awayTeam:{...away,score:4},homeTeam:{...home,score:2}};
     stateFixtures.set(slowId,{landing:slowLanding,box:{...box,...slowLanding},pbp:{...pbp,...slowLanding}});
     stateFixtures.set(nextId,{landing:nextLanding,box:{...box,...nextLanding},pbp:{...pbp,...nextLanding}});
     let releaseSlow, seenSlow;
     const slowGate=new Promise(resolve=>{releaseSlow=resolve});
     const slowSeen=new Promise(resolve=>{seenSlow=resolve});
     const slowRoute=async route=>{seenSlow();await slowGate;await route.fulfill({json:{...pbp,...slowLanding,awayTeam:{...away,score:9}}})};
     const slowURL=u=>u.pathname.endsWith('/functions/v1/nhl-feed')&&u.searchParams.get('kind')==='playbyplay'&&u.searchParams.get('id')===String(slowId);
     await page.route(slowURL,slowRoute);
     try{
      await page.evaluate(id=>window.BangerNativeOriginalDetail.open(id),slowId);
      await Promise.race([slowSeen,new Promise((_,reject)=>setTimeout(()=>reject(Error('slow play-by-play request missing')),10000))]);
      await page.evaluate(id=>window.BangerNativeOriginalDetail.open(id),nextId);
      await modal.locator('.match-broadcast-score').waitFor();
      assert.equal(await modal.locator('.arenanum').innerText(),'4 : 2');
      const response=page.waitForResponse(res=>slowURL(new URL(res.url())));
      releaseSlow();
      await response;
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await modal.locator('.arenanum').innerText(),'4 : 2','late previous-game response must not overwrite current score');
      assert.equal(await modal.count(),1);
      await modal.locator('#closeArena').click();
      await modal.waitFor({state:'hidden'});
      await page.waitForFunction(()=>!history.state?.bangerModal);
     }finally{releaseSlow();await page.unroute(slowURL,slowRoute)}
     console.log('Original native game switch PASS: delayed previous-game play-by-play response isolated');
    }
    assert.deepEqual(errors,[]);
    console.log('Original native game center PASS',width,'px: cards, tabs, players, stats, video, same-document navigation and Back');
   }finally{await page.close()}
  }
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
