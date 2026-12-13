const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { chromium } = require('playwright');

// Wait for visible image requests only; never let a remote portrait block CI indefinitely.
async function capture(page,name){
 const images=await page.evaluate(async()=>{
  const visible=Array.from(document.images).filter(img=>{const r=img.getBoundingClientRect();return r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight});
  for(const img of visible)img.loading='eager';
  await Promise.race([Promise.allSettled(visible.map(img=>img.decode())),new Promise(resolve=>setTimeout(resolve,3000))]);
  return {visible:visible.length,loaded:visible.filter(img=>img.complete&&img.naturalWidth>0).length};
 });
 await page.screenshot({path:'unified-nav-screenshots/'+name+'.png'});
 console.log('Screenshot asset coverage',name,images);
}

async function checkLocalOnly(browser,compatibility=false){
  const basic=JSON.parse(await fs.readFile('data/nhl.json','utf8'));
  const season=JSON.parse(await fs.readFile('data/player-stats.json','utf8'));
  const catalog=JSON.parse(await fs.readFile('nhl_goalies.json','utf8'));
  const game=Object.values(basic.scores).flat().find(g=>['OFF','FINAL'].includes(g.gameState));
  assert.ok(game,'committed schedule contains a completed game');
  const page=await browser.newPage({viewport:{width:390,height:800}});
  const remote=[],local=[];
  let failBasic=false;
  try{
    await page.clock.setFixedTime(new Date(Math.max(Date.parse(basic.updatedAt),Date.parse(season.updatedAt),Date.parse(catalog.updatedAt))+60000));
    page.on('request',req=>{const url=req.url();if(url.includes('banger-nhl-live-vol2'))remote.push(url);if(url.includes('/data/'))local.push(url)});
    await page.route('https://raw.githubusercontent.com/**',r=>r.abort());
    await page.route('**/data/nhl.json',r=>failBasic?r.fulfill({status:503,json:{}}):r.continue());
    const detail={id:game.id,updatedAt:basic.updatedAt,state:'FINAL',period:3,
      away:{...game.awayTeam,groups:{forwards:[],defense:[],goalies:[]}},
      home:{...game.homeTeam,groups:{forwards:[],defense:[],goalies:[]}},
      events:[{type:'game-end',period:3,time:'20:00',assists:[]}]};
    // Exercise the same native detail during a feed outage and in compatibility mode.
    await page.route('**/functions/v1/nhl-feed?**',r=>r.fulfill({status:503,json:{}}));
    await page.route('**/data/games/'+game.id+'.json',r=>r.fulfill({json:detail}));
    await page.goto('http://127.0.0.1:8765/index.html'+(compatibility?'?data=local':'')+'#home',{waitUntil:'load'});
    assert.equal(await page.evaluate(()=>localDataOnly),compatibility);
    await page.waitForFunction(()=>document.querySelector('#source-label').textContent.includes('VLASTNÍ'));
    await page.locator('#nav button[data-tab="goalies"]').click();
    await page.locator('[data-goalie-team="DAL"]').waitFor();
    assert.equal(await page.locator('[data-goalie-team]').count(),32);
    assert.equal(await page.locator('[data-goalie-id]').count(),catalog.goalies.length);
    await page.locator('#goalie-club').selectOption('DAL');
    await page.waitForFunction(()=>document.querySelectorAll('[data-goalie-team]').length===1&&document.querySelector('[data-goalie-team]')?.dataset.goalieTeam==='DAL');
    assert.equal(await page.locator('[data-goalie-id]').count(),catalog.goalies.filter(p=>p.team==='DAL').length);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'goalie cards must fit mobile viewport');
    await capture(page,'goalie-directory-390');
    console.log('Goalie directory PASS: 32 clubs, '+catalog.goalies.length+' matched identities, DAL filter');
    await page.locator('#nav button[data-tab="stats"]').click();
    await page.waitForFunction(()=>typeof seasonStats!=='undefined'&&seasonStats?.skaters?.length>0);
    assert.equal(await page.evaluate(()=>seasonStats.skaters.length),season.skaters.length);
    await page.evaluate(id=>openMatch(id),game.id);
    await page.locator('#liveArena .match-broadcast-score').waitFor();
    assert.match(await page.locator('#liveArena .arenascore').innerText(),new RegExp(game.awayTeam.abbrev));
    await page.locator('#liveArena #closeArena').click();
    await page.waitForFunction(()=>!history.state?.bangerModal);
    failBasic=true;
    const retained=await page.evaluate(async()=>{const before=snapshot.updatedAt;await data(true);return {same:snapshot.updatedAt===before,failed:dataFailed}});
    assert.deepEqual(retained,{same:true,failed:true});
    assert.ok(local.some(url=>url.endsWith('/data/nhl.json')));
    assert.ok(local.some(url=>url.endsWith('/data/player-stats.json')));
    assert.ok(local.some(url=>url.endsWith('/data/games/'+game.id+'.json')));
    failBasic=false;
    const recovered=await page.evaluate(async()=>{await data(true);return {failed:dataFailed,source:dataSource}});
    assert.deepEqual(recovered,{failed:false,source:'local'});
    await page.route('**/rest/v1/**',r=>r.fulfill({json:[]}));
    await page.route('**/functions/v1/nhl-feed?**',r=>r.fulfill({json:{games:[],standings:[],data:[],total:0}}));
    await page.evaluate(()=>window.__fanNavigationMarker='same-document');
    await page.locator('#nav button[data-tab="analyst"]').click();
    await page.locator('#panel').getByRole('heading',{name:'Analýza zápasů NHL',exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.__fanNavigationMarker),'same-document');
    assert.equal(await page.locator('#nav button[data-tab="analyst"]').getAttribute('aria-current'),'page');
    await page.locator('[data-classic-compat]').click();
    await page.waitForURL(compatibility?/classic\.html\?tab=analyst&shell=unified&data=local/:/classic\.html\?tab=analyst&shell=unified$/);
    const unified=page.locator('.unified-fan-nav.banger-shell-nav');
    await unified.waitFor();
    await unified.getByRole('link',{name:'Brankáři'}).click();
    await page.waitForURL(compatibility?/index\.html\?data=local#goalies/:/index\.html#goalies/);
    await page.locator('[data-goalie-team="DAL"]').waitFor();
    assert.equal(await page.evaluate(()=>localDataOnly),compatibility);
    console.log('Local preview survives shared-shell round trip PASS');
    assert.deepEqual(remote,[],'local-only mode must never contact VOL2, including failures');
    console.log('Local-only public data PASS: schedule, season, game fixture, outage retention; VOL2 requests=0');
  }catch(error){console.error('Local preview failure:',await page.locator('#panel').innerText().catch(()=>''));throw error}finally{await page.close()}
}

async function checkNativeAnalyst(browser){
 const basic=JSON.parse(await fs.readFile('data/nhl.json','utf8'));
 const game=Object.values(basic.scores).flat().find(g=>['OFF','FINAL'].includes(g.gameState));
 assert.ok(game,'completed match fixture');
 const page=await browser.newPage({viewport:{width:390,height:800}});
 const errors=[],warnings=[],documents=[];let failReport=true,failCore=false,failVerified=false,failExpanded=true,expandedRequests=0;
 page.on('pageerror',error=>errors.push(error.message));
 page.on('console',message=>{if(['warning','error'].includes(message.type()))warnings.push(message.text())});
 page.on('request',req=>{if(req.isNavigationRequest()&&req.resourceType()==='document')documents.push(req.url())});
 try{
  await page.route(/\/expanded-stats\.js(?:\?|$)/,route=>{expandedRequests++;return failExpanded?route.abort('failed'):route.continue()});
  const fixed=new Date(Date.parse(basic.updatedAt)+60000);
  const day=fixed.toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'});
  await page.clock.setFixedTime(fixed);
  await page.route('https://raw.githubusercontent.com/**',r=>r.abort());
  await page.route('**/data/nhl.json',r=>r.fulfill({json:{...basic,scores:{[day]:[game]}}}));
  const detail={id:game.id,updatedAt:basic.updatedAt,state:'FINAL',period:3,
    away:{...game.awayTeam,groups:{forwards:[],defense:[],goalies:[]}},
    home:{...game.homeTeam,groups:{forwards:[],defense:[],goalies:[]}},events:[]};
  await page.route('**/data/games/'+game.id+'.json',r=>r.fulfill({json:detail}));
  await page.route('**/rest/v1/**',r=>{
   const path=new URL(r.request().url()).pathname;
   if(path.endsWith('/nhl_core_model_accuracy')||path.endsWith('/nhl_core_model_head_to_head')){
    if(failCore)return r.fulfill({status:503,json:{}});
    return r.fulfill({json:[{model:'CORE 3.0',games:path.endsWith('/nhl_core_model_accuracy')?8:4,winner_accuracy_pct:50,goal_mae:1.2}]});
   }
   if(path.endsWith('/nhl_core_model_trend')){
    const q=new URL(r.request().url()).searchParams;
    const rows=['CORE 3.0','CORE 3.1','CORE 3.2','CORE 3.3','CORE 4.0'].flatMap(model=>Array.from({length:260},(_,i)=>({model,games:i+1,winner_accuracy_pct:50})));
    const offset=Number(q.get('offset')||0),limit=Number(q.get('limit')||1000);
    return r.fulfill({json:rows.slice(offset,offset+limit)});
   }
   if(path.endsWith('/nhl_prediction_archive')&&new URL(r.request().url()).searchParams.get('select')?.includes('core41_predicted_at,core42_away')){
    if(failVerified)return r.fulfill({status:503,json:{}});
    return r.fulfill({headers:{'content-range':'0-0/1'},json:[{game_id:987654321,status:'final',away_team:'DAL',home_team:'BOS',actual_away:3,actual_home:2,core41_away:3,core41_home:2,core41_predicted_at:'2026-11-09T19:00:00Z',core42_away:1,core42_home:2,core42_predicted_at:'2026-11-09T19:00:00Z'}]});
   }
   if(path.endsWith('/nhl_core43_public_schedule_evidence'))return r.fulfill({headers:{'content-range':'0-0/1'},json:[{game_id:987654321,away_team:'DAL',home_team:'BOS',kickoff_at:'2026-11-09T20:00:00Z'}]});
   return r.fulfill({json:[]});
  });
  await page.route('**/v1/club-schedule-season/**',r=>r.fulfill({json:{games:[]}}));
  await page.route('**/functions/v1/nhl-feed?**',r=>{
   const kind=new URL(r.request().url()).searchParams.get('kind');
   if(kind==='game'&&failReport)return r.fulfill({status:503,json:{}});
   if(kind==='game')return r.fulfill({json:{id:game.id,season:20262027,gameDate:day,gameState:'FINAL',awayTeam:game.awayTeam,homeTeam:game.homeTeam}});
   if(kind==='standings')return r.fulfill({json:{standings:[game.awayTeam.abbrev,game.homeTeam.abbrev].map(code=>({teamAbbrev:{default:code},gamesPlayed:17,points:24,goalFor:54,goalAgainst:43}))}});
   return r.fulfill({json:{games:[],standings:[],data:[],total:0}});
  });
  await page.goto('http://127.0.0.1:8765/index.html#home');
  await page.evaluate(()=>window.__nativeMarker=true);
  await page.locator('#nav button[data-tab="analyst"]').click();
  const list=page.locator('.fan-analyst-view .analyst-list-card');
  await list.waitFor();
  assert.equal(await list.count(),1);
  assert.ok(await list.evaluate(el=>getComputedStyle(el).backgroundImage.includes('stadium-ice.webp')),'analyst card shares stadium ice');
  assert.equal(await list.locator('[data-analyze]').getAttribute('data-analyze'),String(game.id));
  assert.equal(await page.evaluate(()=>window.__nativeMarker),true);
  assert.equal(new URL(page.url()).hash,'#analyst');
  const core=page.locator('#fan-core-performance #corePerformancePanel');
  const research=page.locator('#fan-research-center');
  await research.waitFor();
  assert.match(await research.innerText(),/12\. 12\. 2026/);
  assert.match(await research.innerText(),/Nejde o živý monitoring/);
  assert.equal(await research.locator('details').count(),5);
  assert.equal(await research.locator('details[open]').count(),0);
  assert.ok(await research.evaluate(el=>!!(document.querySelector('.fan-analyst-view').compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING)),'match information precedes research');
  await research.locator('summary').nth(0).click();
  assert.equal(await research.locator('tbody tr').count(),10);
  assert.match(await research.innerText(),/928 z 1308/);
  assert.match(await research.innerText(),/173 z 510/);
  assert.ok(await research.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'research fits viewport');
  await research.locator('summary').nth(0).click();
  await research.locator('summary').nth(3).click();
  assert.match(await research.innerText(),/aktuální stav exekutoru neověřen/);
  await research.locator('summary').nth(3).click();
  const cards=core.locator('.core-summary-card');
  await cards.first().waitFor();
  assert.deepEqual(await cards.locator('strong').allTextContents(),['100,0 %','0,0 %']);
  assert.match(await cards.nth(1).innerText(),/Produkční generace/);
  assert.match(await core.locator('.core-delta').innerText(),/-100,0 p\. b\./);
  assert.ok(await core.locator('.core-summary-grid').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'summary cards fit viewport');
  const deepDive=core.locator('[data-core-deep-dive]');
  assert.equal(await deepDive.getAttribute('open'),null,'technical charts are collapsed on fan entry');
  assert.equal(await core.locator('[data-core-comparison]').isVisible(),false);
  await deepDive.locator(':scope > summary').click();
  assert.equal(await core.locator('[data-core-history]').getAttribute('open'),null);
  const history=core.locator('[data-core-games]');
  assert.equal(await history.getAttribute('open'),null);
  await history.locator('summary').click();
  const records=history.locator('.core-game-record');
  await records.first().waitFor();
  assert.equal(await records.count(),1);
  assert.match(await records.first().locator('.core-game-score').innerText(),/DAL\s+3 : 2\s+BOS/);
  assert.match(await records.first().innerText(),/3,00 : 2,00/);
  assert.match(await records.first().innerText(),/1,00 : 2,00/);
  assert.match(await records.first().innerText(),/Vítěz správně/);
  assert.match(await records.first().innerText(),/Vítěz nesprávně/);
  assert.match(await records.first().innerText(),/MAE 1,000/);
  assert.equal(await records.first().locator('img').count(),2);
  assert.ok(await history.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'verified game history fits viewport');
  await history.locator('[data-game-history-mode="all"]').click();
  assert.equal(await history.locator('[data-game-history-mode="all"]').getAttribute('aria-pressed'),'true');
  await history.locator('[data-game-history-mode="paired"]').click();
  await history.locator('summary').click();
  assert.equal(await core.locator('[data-core-verified-details]').getAttribute('open'),null);
  await core.locator('[data-core-verified-details]>summary').click();
  await core.locator('[data-core-verified-table] table').first().waitFor();
  await core.locator('[data-core-verified-details]>summary').click();
  await core.locator('[data-core-history]>summary').click();
  await core.locator('[data-core-body] tbody tr').waitFor();
  assert.ok(await core.evaluate(el=>getComputedStyle(el).backgroundImage.includes('stadium-ice.webp')),'CORE panel shares stadium ice');
  assert.equal(await core.locator('[data-core-body] tbody tr td').nth(1).textContent(),'4');
  await core.locator('[data-core-mode="all"]').click();
  assert.equal(await core.locator('[data-core-body] tbody tr td').nth(1).textContent(),'8');
  assert.equal(await core.locator('[data-core-mode="all"]').getAttribute('aria-pressed'),'true');
  await core.locator('[data-core-trend] svg').waitFor();
  assert.ok(await core.evaluate(el=>!!(el.compareDocumentPosition(document.querySelector('.analyst-tools-grid'))&Node.DOCUMENT_POSITION_FOLLOWING)));
  assert.ok(await page.locator('.analyst-tools-grid').evaluate(el=>!!(el.compareDocumentPosition(document.querySelector('.fan-analyst-view'))&Node.DOCUMENT_POSITION_FOLLOWING)));
  assert.equal(await page.locator('.analyst-tools-grid>button[data-analytics-section]').count(),6);
  assert.deepEqual(await core.locator('#coreTrendModel option').evaluateAll(nodes=>nodes.map(el=>el.value)),['CORE 3.0','CORE 3.1','CORE 3.2','CORE 3.3','CORE 4.0','CORE 4.1','CORE 4.2']);
  assert.equal(await core.locator('#coreTrendModel').inputValue(),'CORE 4.2');
  await core.locator('#coreTrendModel').selectOption('CORE 4.0');
  assert.match(await core.locator('.core-chart-meta').innerText(),/260 zápasů/);
  await core.locator('#coreTrendModel').selectOption('CORE 4.1');
  assert.match(await core.locator('.core-chart-meta').innerText(),/100,0 %/);
  const comparison=core.locator('[data-core-comparison]');
  await comparison.locator('svg').waitFor();
  assert.equal(await comparison.locator('.core-compare-legend>div').count(),2);
  assert.equal(await comparison.locator('[data-core-series="CORE 4.1"]').count(),1);
  assert.equal(await comparison.locator('[data-core-series="CORE 4.2"]').count(),1);
  assert.equal(await comparison.locator('.core-compare-line.dashed').count(),1);
  assert.deepEqual(await comparison.locator('.core-compare-legend strong').allTextContents(),['100,0 %','0,0 %']);
  await comparison.locator('[data-compare-control="metric"][data-compare-value="mae"]').click();
  assert.deepEqual(await comparison.locator('.core-compare-legend strong').allTextContents(),['0,000','1,000']);
  await comparison.locator('[data-compare-control="window"][data-compare-value="20"]').click();
  assert.match(await comparison.innerText(),/není dostatek ověřených údajů/);
  assert.equal(await comparison.locator('svg').count(),0);
  await comparison.locator('[data-compare-control="window"][data-compare-value="0"]').click();
  await comparison.locator('[data-compare-control="scope"][data-compare-value="all"]').click();
  assert.equal(await comparison.locator('[data-compare-control="scope"][data-compare-value="all"]').getAttribute('aria-pressed'),'true');
  assert.match(await comparison.innerText(),/Vlastní vzorky se mohou lišit/);
  assert.ok(await comparison.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'comparison fits viewport');

  failCore=true;
  await core.locator('[data-core-refresh]').click();
  await core.getByText('Přehled se nepodařilo načíst:',{exact:false}).waitFor();
  await cards.first().waitFor({state:'attached'});
  assert.equal(await cards.count(),2,'legacy failure must not hide verified results');
  assert.equal(await records.count(),1,'verified history survives legacy failure');
  failCore=false;
  failVerified=true;
  await core.locator('[data-core-refresh]').click();
  await core.getByText('Ověřená data CORE 4.1 / 4.2 momentálně nejsou dostupná.',{exact:false}).waitFor();
  await core.locator('[data-core-body] tbody tr').waitFor();
  assert.equal(await cards.count(),0,'failed verified refresh must not retain old cards');
  assert.equal(await records.count(),0,'failed verified refresh clears old history');
  assert.equal(await core.locator('#coreTrendModel option[value="CORE 4.2"]').count(),0);
  failVerified=false;
  await core.locator('[data-core-refresh]').click();
  await cards.first().waitFor();
  await core.locator('[data-core-body] tbody tr').waitFor();
  assert.equal(await core.count(),1);
  await deepDive.locator(':scope > summary').click();
  assert.equal(await core.locator('[data-core-comparison]').isVisible(),false);
  console.log('NATIVE CORE PERFORMANCE PASS: fan-first summary, optional historical panel, mode, graph, verified view, error/retry');
  await list.locator('[data-game]').click();
  await page.locator('#liveArena .match-broadcast-score').waitFor();
  assert.match(await page.locator('#liveArena .arenascore').innerText(),new RegExp(game.awayTeam.abbrev));
  await page.locator('#liveArena #closeArena').click();
  await page.waitForFunction(()=>!history.state?.bangerModal);
  await page.goBack();
  await page.locator('#nav button[data-tab="home"][aria-current="page"]').waitFor();
  await page.goForward();
  await list.waitFor();
  assert.equal(await page.evaluate(()=>window.__nativeMarker),true);
  await page.reload();
  await list.waitFor();
  assert.equal(await page.evaluate(()=>typeof selectPregameGoalie),'function','native report must load the same verified goalie selector');
  const before=documents.length,reportUrl=page.url();
  const trigger=list.locator('[data-analyze]');
  await trigger.click();
  const dialog=page.getByRole('dialog',{name:'BANGER ANALYST PRO'});
  await dialog.getByText('Detail zápasu není dostupný').waitFor();
  assert.equal(await page.locator('#fan-app').evaluate(el=>el.inert),true);
  assert.equal(page.url(),reportUrl);
  failReport=false;
  await dialog.getByRole('button',{name:'Zkusit znovu'}).click();
  await dialog.locator('.analysis-match').waitFor();
  await dialog.locator('.analyst-expert-report').waitFor({state:'attached'});
  assert.equal(await dialog.locator('.analysis-card').evaluate(el=>el.scrollWidth<=el.clientWidth+2),true);
  await dialog.locator('[data-ux-jump="report"]').click();
  await dialog.locator('.analyst-expert-report[open]').waitFor();
  await dialog.getByRole('button',{name:'Zavřít'}).click();
  await dialog.waitFor({state:'detached'});
  assert.equal(await page.locator('#fan-app').evaluate(el=>el.inert),false);
  assert.equal(await trigger.evaluate(el=>document.activeElement===el),true);
  assert.equal(page.url(),reportUrl);
  assert.equal(documents.length,before);
  assert.equal(await page.locator('iframe').count(),0);
  assert.deepEqual(errors,[]);
  assert.equal(expandedRequests,0,'optional stats script must not load before the view is opened');
  assert.equal(await page.evaluate(()=>typeof window.BangerExpandedStats),'undefined');
  await page.evaluate(()=>window.__nativeToolsMarker=true);
  await page.locator('#panel [data-tab="advanced"]').click();
  await page.getByText('Rozšířené statistiky se nepodařilo načíst.',{exact:false}).first().waitFor();
  assert.equal(expandedRequests,1);
  failExpanded=false;
  await page.locator('#panel [data-refresh]').click();
  await page.locator('#fan-expanded-stats [data-adv-section]').first().waitFor();
  assert.equal(await page.locator('#fan-expanded-stats [data-adv-section]').count(),6);
  assert.equal(new URL(page.url()).hash,'#advanced');
  assert.equal(await page.locator('#nav [data-tab="analyst"]').getAttribute('aria-current'),'page');
  assert.equal(await page.evaluate(()=>window.__nativeToolsMarker),true);
  assert.equal(documents.length,before);
  await page.locator('#panel [data-tab="analyst"]').click();
  await list.waitFor();
  assert.equal(await page.evaluate(()=>window.__nativeToolsMarker),true);
  assert.equal(documents.length,before);
  assert.equal(await page.locator('#panel [data-classic-compat]').count(),0);
  assert.equal(await page.locator('footer [data-classic-compat]').count(),1);
  assert.equal(await page.locator('#panel [data-legacy-analytics]').count(),0);
  console.log('NATIVE ANALYST PASS: same document list and full report, error/retry, focus, history, no classic navigation');
  await page.locator('#panel [data-analytics-section="defense"]').click();
  await page.locator('#fan-expanded-stats [data-adv-section="defense"].selected').waitFor();
  assert.equal(expandedRequests,2,'one failed request, one successful request; direct category entry reuses module');
  await page.locator('#panel [data-tab="analyst"]').click();
  await list.waitFor();
  assert.deepEqual(errors,[]);
  console.log('NATIVE TOOLS PASS: lazy stats load, failure/retry, reuse, same-document return, optional legacy footer only');
 }catch(error){
  console.error('NATIVE ANALYST DIAGNOSTICS',JSON.stringify({errors,warnings:warnings.slice(-15),url:page.url(),report:await page.locator('.analysis-panel').innerText({timeout:1000}).catch(()=>null)}).slice(0,6000));
  throw error;
 }finally{await page.close()}
}

async function checkPreferences(browser){
 const url='http://127.0.0.1:8765/';
 const a=await browser.newContext({viewport:{width:390,height:800}});
 const b=await browser.newContext({viewport:{width:390,height:800}});
 try{
  const pa=await a.newPage(),pb=await b.newPage();
  for(const p of [pa,pb]){
   await p.route('https://raw.githubusercontent.com/**',r=>r.abort());
   await p.route('**/rest/v1/**',r=>r.fulfill({json:[]}));
   await p.route('**/functions/v1/nhl-feed?**',r=>r.fulfill({json:{games:[],standings:[],data:[],total:0}}));
   await p.goto(url+'index.html#arena');
   await p.locator('#club').waitFor();
  }
  await pa.locator('#club').selectOption('BOS');
  await pa.locator('[data-set-favorite]').click();
  await pa.waitForFunction(()=>document.querySelector('#favorite-logo').alt==='BOS');
  await pb.locator('#club').selectOption('TOR');
  await pb.locator('[data-set-favorite]').click();
  await pb.waitForFunction(()=>document.querySelector('#favorite-logo').alt==='TOR');
  await pa.locator('#club').selectOption('NYR');
  await pa.waitForFunction(()=>document.querySelector('#club')?.value==='NYR');
  assert.equal(await pa.locator('#favorite-logo').getAttribute('alt'),'BOS');
  await pa.locator('[data-lineup-target="roster"]').click();
  await pa.waitForFunction(()=>location.hash==='#lineups'&&document.querySelector('#club')?.value==='NYR');
  await pa.locator('#club').selectOption('EDM');
  await pa.waitForFunction(()=>document.querySelector('#club')?.value==='EDM');
  assert.equal(await pa.locator('#favorite-logo').getAttribute('alt'),'BOS');
  await pa.locator('#nav button[data-tab="arena"]').click();
  await pa.waitForFunction(()=>location.hash==='#arena'&&document.querySelector('#club')?.value==='NYR');
  await pa.reload();
  await pa.waitForFunction(()=>document.querySelector('#club')?.value==='NYR'&&document.querySelector('#favorite-logo')?.alt==='BOS');
  assert.equal(await pb.locator('#favorite-logo').getAttribute('alt'),'TOR');
  assert.equal(await pa.evaluate(()=>localStorage.getItem('banger-favorite-team-v1')),'BOS');
  assert.equal(await pb.evaluate(()=>localStorage.getItem('banger-favorite-team-v1')),'TOR');
  await pa.locator('#nav button[data-tab="analyst"]').click();
  await pa.locator('[data-classic-compat]').click();
  await pa.waitForURL(/classic\.html\?tab=analyst&shell=unified/);
  await pa.waitForFunction(()=>document.querySelector('#unified-favorite-logo')?.alt==='BOS');
  await pa.locator('.unified-fan-nav').getByRole('link',{name:'Aréna'}).click();
  await pa.waitForFunction(()=>document.querySelector('#club')?.value==='NYR'&&document.querySelector('#favorite-logo')?.alt==='BOS');
  await pa.locator('#club').selectOption('BOS');
  await pa.locator('[data-set-favorite]').click();
  await pa.waitForFunction(()=>document.querySelector('#favorite-logo')?.alt==='DAL');
  assert.equal(await pa.evaluate(()=>localStorage.getItem('banger-favorite-team-v1')),null);
  assert.equal(await pb.evaluate(()=>localStorage.getItem('banger-favorite-team-v1')),'TOR');
  // A legacy browsing key must not silently become an explicit favorite.
  await pa.evaluate(()=>{localStorage.removeItem('banger-arena-last-team-v1');localStorage.setItem('banger-vol2-team','WSH')});
  await pa.reload();
  await pa.waitForFunction(()=>document.querySelector('#club')?.value==='WSH');
  assert.equal(await pa.evaluate(()=>localStorage.getItem('banger-favorite-team-v1')),null);
  assert.equal(await pa.locator('#favorite-logo').getAttribute('alt'),'DAL');
  console.log('USER PREFERENCES PASS: two isolated contexts, arena/lineups separation, reload, classic header, reset, legacy browsing migration');
 }finally{await a.close();await b.close()}
}

(async () => {
  const browser = await chromium.launch({headless:true});
  await fs.mkdir('unified-nav-screenshots',{recursive:true});
  try {
    for (const width of [360,390,430,1280]) {
      const page = await browser.newPage({viewport:{width,height:width<480?800:900}});
      try {
        // Keep navigation deterministic and independent of VOL2 availability.
        await page.route('https://raw.githubusercontent.com/**', route=>route.abort());
        await page.goto('http://127.0.0.1:8765/index.html#home',{waitUntil:'load'});
        await page.locator('#nav button[data-tab="home"][aria-current="page"]').waitFor();
        const layout = await page.locator('#nav').evaluate(el=>{
          const buttons=Array.from(el.querySelectorAll('button'));
          return {count:buttons.length,columns:getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length,
            fits:buttons.every(b=>{const r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&r.height>=44;})};
        });
        assert.equal(layout.count,8,'all eight navigation items');
        assert.equal(layout.columns,width<480?4:8,'responsive columns');
        assert.ok(layout.fits,'navigation must fit viewport and retain touch targets');
        const select=async name=>{
          await page.locator('#nav button[data-tab="'+name+'"]').click();
          await page.waitForFunction(t=>location.hash==='#'+t&&document.querySelector('#nav button[data-tab="'+t+'"]')?.getAttribute('aria-current')==='page',name);
        };
        for(const [name,heading] of [['arena',null],['home','Dnešní zápasy'],['lineups','Sestavy NHL'],['goalies','Brankáři NHL'],['news','NHL Novinky'],['analyst','Analýza zápasů NHL']]){
          await select(name);
          await page.waitForFunction(()=>!document.querySelector('#panel .loading')&&document.querySelector('#panel')?.textContent.trim().length>0);
          assert.equal(await page.getByRole('heading',{name:'Data nejsou dostupná',exact:true}).count(),0,'section '+name+' rendered without fatal data error');
          if(heading)await page.locator('#panel').getByRole('heading',{name:heading,exact:false}).first().waitFor();
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'section '+name+' must fit viewport');
          if(name==='news'||name==='analyst'){
            const selector=name==='news'?'.news-card':'.fan-analyst-view .analyst-list-card';
            const cards=page.locator('#panel '+selector);
            if(await cards.count())assert.ok(await cards.evaluateAll(els=>els.every(el=>getComputedStyle(el).backgroundImage.includes('stadium-ice.webp'))),'shared ice background '+name);
          }
          await capture(page,name+'-'+width);
          console.log('Unified section PASS',name,width);
        }
        await select('games');
        await page.locator('#panel').getByRole('heading',{name:'Kalendář zápasů',exact:false}).waitFor();
        await capture(page,'games-'+width);
        await select('stats');
        await page.locator('#panel').getByRole('heading',{name:'Statistiky NHL',exact:true}).waitFor();
        await capture(page,'stats-'+width);
        console.log('Unified section PASS games and stats',width);
        await page.goBack();
        await page.waitForFunction(()=>location.hash==='#games'&&document.querySelector('#nav button[data-tab="games"]')?.getAttribute('aria-current')==='page');
        await page.reload({waitUntil:'load'});
        await page.locator('#nav button[data-tab="games"][aria-current="page"]').waitFor();
        await select('home');
        await capture(page,'fan-'+width);
        console.log('Unified fan navigation PASS',width,layout);
        const fanHeader=await page.locator('.banger-shell-header').evaluate(e=>({height:e.getBoundingClientRect().height,display:getComputedStyle(e).display}));
        await page.route('**/rest/v1/**',r=>r.fulfill({json:[]}));
        await page.route('**/functions/v1/nhl-feed?**',r=>r.fulfill({json:{games:[],standings:[],data:[],total:0}}));
        await page.evaluate(()=>window.__fanNavigationMarker='same-document');
    await page.locator('#nav button[data-tab="analyst"]').click();
    await page.locator('#panel').getByRole('heading',{name:'Analýza zápasů NHL',exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.__fanNavigationMarker),'same-document');
    assert.equal(await page.locator('#nav button[data-tab="analyst"]').getAttribute('aria-current'),'page');
    await page.locator('[data-classic-compat]').click();
        await page.waitForURL(/classic\.html\?tab=analyst&shell=unified/);
        await page.locator('body.banger-unified-classic .banger-shell-header').waitFor();
        const unified=page.locator('.unified-fan-nav.banger-shell-nav');
        await unified.waitFor();
        assert.equal(await unified.locator('a').count(),8);
        assert.equal(await page.locator('#uxMobileNav').isVisible(),false);
        assert.equal(await page.locator('header.top').isVisible(),false);
        assert.equal(await unified.getByRole('link',{name:'Analytika'}).getAttribute('aria-current'),'page');
        const classicHeader=await page.locator('.banger-shell-header').evaluate(e=>({height:e.getBoundingClientRect().height,display:getComputedStyle(e).display}));
        assert.equal(classicHeader.display,fanHeader.display);
        assert.ok(Math.abs(classicHeader.height-fanHeader.height)<=4,'shared header height');
        const classicLayout=await unified.evaluate(el=>({columns:getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length,fits:Array.from(el.querySelectorAll('a')).every(a=>{const r=a.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&r.height>=44;})}));
        assert.equal(classicLayout.columns,width<480?4:8);
        assert.ok(classicLayout.fits,'classic navigation fits');
        await capture(page,'classic-'+width);
        await unified.getByRole('link',{name:'Domů'}).click();
        await page.waitForURL(/index\.html#home/);
        await page.locator('#nav button[data-tab="home"][aria-current="page"]').waitFor();
        await page.goBack();
        await page.locator('body.banger-unified-classic .banger-shell-nav').waitFor();
        console.log('Unified classic shell PASS',width,classicLayout);
      } finally { await page.close(); }
    }
    await checkLocalOnly(browser);
    await checkLocalOnly(browser,true);
    await checkPreferences(browser);
    await checkNativeAnalyst(browser);
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
