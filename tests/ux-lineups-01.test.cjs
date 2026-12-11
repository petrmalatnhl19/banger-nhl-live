const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const html=fs.readFileSync(require('node:path').join(__dirname,'../original-match-detail.js'),'utf8');const classic=fs.readFileSync(require('node:path').join(__dirname,'../classic.html'),'utf8');const controls=fs.readFileSync(require('node:path').join(__dirname,'../original-match-detail-controls.js'),'utf8');const nav=html.split('<nav class="match-tabs"')[1]?.split('</nav>')[0]||'';
test('separate official and projected lineup tabs',()=>{assert.ok(nav.includes('data-match-tab="actual-lineups"'));assert.ok(nav.includes('data-match-tab="lineups"'));assert.ok(html.includes('data-match-pane="actual-lineups"'));assert.ok(html.includes('data-match-pane="lineups"'));assert.ok(html.includes('id="actualLineups"'));assert.ok(html.includes('id="lineupProjection"'))});
test('commentary moved to More',()=>{const menu=nav.split('id="matchMoreMenu"')[1]||'';assert.ok(menu.includes('data-match-tab="commentary"'));assert.ok(html.includes("['commentary','players','penalties'].includes(selected)"))});
test('actual rosters sourced from official boxscore, not projection',()=>{assert.ok(html.includes("const actualRoot=$('actualLineups')"));assert.ok(html.includes('d.playerByGameStats?.[key]'));assert.ok(html.includes('Seznam nemusí odpovídat přesným kombinacím útoků'))});

const vm=require('node:vm');
const finalHelpers=html.slice(html.indexOf('function finalBoxscoreGoalies('),html.indexOf('async function showActualGameGoalies('));
const finalContext=vm.createContext({teamLogo:code=>'https://assets.nhle.com/logos/nhl/svg/'+encodeURIComponent(code)+'_light.svg',dashClubColor:code=>code==='DAL'?'#006847':'#387a9e'});vm.runInContext(finalHelpers,finalContext);
const finalRows=(game,box)=>Array.from(finalContext.finalBoxscoreGoalies(game,box,'awayTeam'),p=>p.playerId);
function finalFixture(){
 const game={id:123,gameState:'OFF',awayTeam:{abbrev:'AAA'}};
 const row=(playerId,starter,toi,shotsAgainst)=>({playerId,position:'G',starter,toi,shotsAgainst});
 return [game,{id:123,gameState:'OFF',awayTeam:{abbrev:'AAA'},playerByGameStats:{awayTeam:{goalies:[row(2,false,'10:00',3),row(1,true,'50:00',20),row(3,false,'00:00',0)]}}}];
}
test('completed boxscore shows starter then replacement and excludes unused backup',()=>{assert.deepEqual(finalRows(...finalFixture()),[1,2]);});
test('completed boxscore rejects wrong game, team and unfinished boxscore',()=>{const [g,b]=finalFixture();assert.deepEqual(finalRows(g,{...b,id:124}),[]);assert.deepEqual(finalRows(g,{...b,awayTeam:{abbrev:'BBB'}}),[]);assert.deepEqual(finalRows(g,{...b,gameState:'LIVE'}),[]);});
test('completed boxscore excludes duplicate IDs and invalid goalie records',()=>{const [g,b]=finalFixture();const rows=b.playerByGameStats.awayTeam.goalies;rows.push({...rows[0]},{playerId:0,position:'G',starter:true},{playerId:9,position:'C',starter:true});assert.deepEqual(finalRows(g,b),[1]);});
test('completed save percentage does not invent a zero for missing or zero-shot data',()=>{const fmt=finalContext.finalGoalieSavePercentage;assert.equal(fmt({savePctg:null}),'—');assert.equal(fmt({savePctg:0,shotsAgainst:0}),'—');assert.equal(fmt({savePctg:0,shotsAgainst:3}),'0.0 %');assert.equal(fmt({savePctg:.954545,shotsAgainst:22}),'95.5 %');assert.equal(fmt({savePctg:-1}),'—');});

function identityFixture(){const game={id:123},side={id:6,abbrev:'BOS'},box={awayTeam:side};const row={playerId:8480280,teamId:6,positionCode:'G',firstName:{default:'Jeremy'},lastName:{default:'Swayman'},headshot:'https://assets.nhle.com/mugs/nhl/20262027/BOS/8480280.png'};return {game,box,play:{id:123,gameState:'OFF',awayTeam:side,rosterSpots:[row]},row};}
test('historical full name and portrait use official same-game identity',()=>{const {game,box,play,row}=identityFixture();const info=finalContext.finalGoalieIdentity(game,box,play,'awayTeam',row.playerId);assert.equal(info.name,'Jeremy Swayman');assert.equal(info.photo,row.headshot);});
test('historical identity rejects wrong team, duplicate IDs and unrelated game',()=>{const {game,box,play,row}=identityFixture();const identify=()=>finalContext.finalGoalieIdentity(game,box,play,'awayTeam',row.playerId);row.teamId=7;assert.equal(identify(),null);row.teamId=6;play.rosterSpots.push({...row});assert.equal(identify(),null);play.rosterSpots.pop();play.id=124;assert.equal(identify(),null);});
test('historical portrait rejects mismatched IDs and third-party URLs',()=>{const {game,box,play,row}=identityFixture();const identify=()=>finalContext.finalGoalieIdentity(game,box,play,'awayTeam',row.playerId);row.headshot='https://example.com/8480280.png';assert.equal(identify().photo,null);row.headshot='https://assets.nhle.com/mugs/nhl/20262027/BOS/9999999.png';assert.equal(identify().photo,null);assert.equal(identify().name,'Jeremy Swayman');});


test('completed goalie team switch does not open a second team profile',()=>{
 const source=controls.match(/btn\.onclick=(event=>\{[^\n]*?sync\(\)\});nav\.appendChild\(btn\)/)?.[1];
 assert.ok(source,'team switch handler found');
 const arena={dataset:{},querySelector:selector=>selector==='#actualGameGoalies'?{dataset:{finalBoxscore:'true'}}:null};
 let stopped=0,synced=0;
 const handler=vm.runInNewContext('('+source+')',{arena,ab:'VAN',sync:()=>synced++});
 handler({stopPropagation:()=>stopped++});
 assert.equal(stopped,1);assert.equal(synced,1);assert.equal(arena.dataset.lineupSelected,'VAN');
});

test('historical goalie cards render both teams independently from the projection filter',()=>{
 const [game,box]=finalFixture();
 game.homeTeam={abbrev:'BBB'};box.homeTeam={abbrev:'BBB'};
 box.playerByGameStats.homeTeam={goalies:[{playerId:4,position:'G',starter:true,toi:'60:00',saves:21,shotsAgainst:23,savePctg:21/23}]};
 finalContext.safe=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const render=key=>finalContext.finalGoalieTeamCard(game,box,key,p=>'Goalie '+p.playerId,x=>x??'—');
 const away=render('awayTeam'),home=render('homeTeam');
 assert.match(away,/data-final-team="AAA"/);assert.match(home,/data-final-team="BBB"/);
 assert.match(away,/Startér/);assert.match(away,/Střídající brankář/);assert.doesNotMatch(away,/data-final-goalie="3"/);
 assert.match(home,/21 \/ 23/);assert.match(home,/91.3 %/);
 assert.doesNotMatch(away+home,/lineup-team-item|data-team=/);
});
test('completed overview owns the only historical goalie container',()=>{
 assert.ok(html.includes('data-match-pane="overview"'));
 assert.ok(html.includes("uxFinal?'<section id=\"actualGameGoalies\" data-final-boxscore=\"true\""));
 assert.equal((html.match(/<section id="actualGameGoalies"/g)||[]).length,1);
 assert.ok(controls.includes("actual?.parentNode===root.parentNode?actual:root"));
});
test('completed overview suppresses duplicate projected goalie cards even when official rows are missing',()=>{
 const source=html.slice(html.indexOf('function mergeLineupGoalieCards('),html.indexOf('function finalBoxscoreGoalies('));
 const projected=[{style:{}},{style:{}}];
 const context=vm.createContext({document:{getElementById:id=>id==='actualGameGoalies'?{dataset:{finalBoxscore:'true'},querySelectorAll:()=>[]}:{querySelectorAll:()=>projected.map(p=>({...p,closest:()=>null}))}}});
 vm.runInContext(source+';mergeLineupGoalieCards()',context);
 assert.ok(projected.every(p=>p.style.display==='none'));
});

test('historical goalie card includes club branding without changing official metrics',()=>{
 const [game,box]=finalFixture();game.awayTeam.abbrev=box.awayTeam.abbrev='DAL';
 finalContext.safe=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const card=finalContext.finalGoalieTeamCard(game,box,'awayTeam',p=>'Goalie '+p.playerId,x=>x??'—');
 assert.match(card,/DAL_light\.svg/);assert.match(card,/--final-club:#006847/);
 assert.match(card,/width="84" height="84"/);assert.match(card,/Střídající brankář/);
 game.awayTeam.abbrev=box.awayTeam.abbrev='<invalid>';
 const unknown=finalContext.finalGoalieTeamCard(game,box,'awayTeam',p=>'Goalie '+p.playerId,x=>x??'—');
 assert.doesNotMatch(unknown,/final-goalie-club-logo/);assert.match(unknown,/&lt;invalid&gt;/);
});


// The fan-facing special-unit cards independently enforce the roster identity contract.
const fanSource=fs.readFileSync(require('node:path').join(__dirname,'../arena.js'),'utf8');
const specialHelper=fanSource.slice(fanSource.indexOf('function verifiedSpecialUnits('),fanSource.indexOf('function specialTeamsView('));
const specialContext=vm.createContext({});
vm.runInContext(specialHelper,specialContext);
function specialFixture(){
 const names=Array.from({length:10},(_,i)=>'Player '+String.fromCharCode(65+i));
 return [{powerplay:[names.slice(0,5),names.slice(5)],powerplayPlayerIds:[[1,2,3,4,5],[6,7,8,9,10]],powerplaySource:{status:'undated_projection'}},{forwards:names.slice(0,6),defense:names.slice(6),goalies:['Goalie Test'],playerIds:{...Object.fromEntries(names.map((n,i)=>[n,i+1])),'Goalie Test':99}}];
}
test('fan PP accepts roster-matched units',()=>{const [l,r]=specialFixture();assert.equal(specialContext.verifiedSpecialUnits(l,r,'powerplay',5),true)});
test('fan PP rejects swapped player IDs and foreign IDs',()=>{const [l,r]=specialFixture();l.powerplayPlayerIds[0]=[2,1,3,4,5];assert.equal(specialContext.verifiedSpecialUnits(l,r,'powerplay',5),false);l.powerplayPlayerIds[0][0]=999;assert.equal(specialContext.verifiedSpecialUnits(l,r,'powerplay',5),false)});
test('fan PP rejects goalies and missing roster',()=>{const [l,r]=specialFixture();l.powerplay[0][0]='Goalie Test';l.powerplayPlayerIds[0][0]=99;assert.equal(specialContext.verifiedSpecialUnits(l,r,'powerplay',5),false);assert.equal(specialContext.verifiedSpecialUnits(l,null,'powerplay',5),false)});
test('fan PP rejects ambiguous names and missing source',()=>{const [l,r]=specialFixture();r.forwards.push('Player-A');r.playerIds['Player-A']=100;assert.equal(specialContext.verifiedSpecialUnits(l,r,'powerplay',5),false);delete l.powerplaySource;assert.equal(specialContext.verifiedSpecialUnits(l,r,'powerplay',5),false)});


// Historical overlaps are not promoted to projected or confirmed PP1/PK1.
const historySource=fanSource.slice(fanSource.indexOf('function validHistoricalGroup('),fanSource.indexOf('async function rosterPage('));
const historyContext=vm.createContext({section:(title,body)=>'<section><h2>'+title+'</h2>'+body+'</section>',esc:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),lineupDate:()=> '08.12.2026',lineupPlayer:(name,club,code,id)=>'<span data-player="'+id+'">'+name.replaceAll('<','&lt;').replaceAll('>','&gt;')+'</span>'});
vm.runInContext(historySource,historyContext);
function historyFixture(){
 const pp={playerIds:[1,2,3,4,5],names:['A','B','C','D','E'],seconds:75};
 const pk={playerIds:[6,7,8,9],names:['F','G','H','I'],seconds:43};
 return {mode:'historical_regulation_5v4_shift_overlap',teams:{DAL:{available:true,gameId:2026020001,startTimeUTC:'2025-12-08T01:00:00Z',powerplay:{observedSeconds:100,combinations:[pp]},penaltykill:{observedSeconds:50,combinations:[pk]}}}};
}
test('historical groups display shared time, not projected depth chart',()=>{const html=historyContext.historicalSpecialTeamsView(historyFixture(),'DAL');assert.match(html,/ODEHRANÉ UTKÁNÍ/);assert.match(html,/1:15/);assert.match(html,/0:43/);assert.match(html,/5 na 4/);assert.match(html,/4 na 5/);assert.match(html,/nejde o oficiální PP1\/PP2/);assert.doesNotMatch(html,/<span class="rink-line-label">PP1/);});
test('historical groups reject duplicate identities and invalid time',()=>{const d=historyFixture();const pp=d.teams.DAL.powerplay;pp.combinations[0].playerIds=[1,1,3,4,5];assert.doesNotMatch(historyContext.historicalSpecialTeamsView(d,'DAL'),/1:15/);pp.combinations[0].playerIds=[1,2,3,4,5];pp.combinations[0].seconds=101;assert.doesNotMatch(historyContext.historicalSpecialTeamsView(d,'DAL'),/data-player="1"/);});
test('historical report cannot be read as a different club or future game',()=>{const d=historyFixture();assert.match(historyContext.historicalSpecialTeamsView(d,'BOS'),/nejsou k dispozici/);d.teams.DAL.startTimeUTC='2999-01-01T00:00:00Z';assert.match(historyContext.historicalSpecialTeamsView(d,'DAL'),/nejsou k dispozici/);});
test('historical missing or wrong mode is explicitly unavailable',()=>{assert.match(historyContext.historicalSpecialTeamsView(null,'DAL'),/nejsou k dispozici/);const d=historyFixture();d.mode='projection';assert.match(historyContext.historicalSpecialTeamsView(d,'DAL'),/nejsou k dispozici/);});


const goalieSource=fanSource.slice(fanSource.indexOf('function verifiedGoalieRows('),fanSource.indexOf('function goalieCatalogView('));
const goalieContext=vm.createContext({colors:{DAL:'#13624d',BOS:'#74601d'}});
vm.runInContext(goalieSource,goalieContext);
function directoryFixture(){
 const catalog={goalies:[{playerId:1,name:'First Goalie',team:'DAL'},{playerId:2,name:'Second Goalie',team:'BOS'}]};
 const roster={teams:{stars:{abbrev:'DAL',goalies:['First Goalie'],playerIds:{'First Goalie':1}},bruins:{abbrev:'BOS',goalies:['Second Goalie'],playerIds:{'Second Goalie':2}}}};
 return [catalog,roster];
}
test('goalie directory matches both club and official player identity',()=>{const [d,r]=directoryFixture();assert.equal(goalieContext.verifiedGoalieRows(d,r).length,2);d.goalies[0].team='BOS';assert.equal(goalieContext.verifiedGoalieRows(d,r).length,1);});
test('goalie directory rejects wrong and duplicate IDs',()=>{const [d,r]=directoryFixture();d.goalies[0].playerId=2;assert.equal(goalieContext.verifiedGoalieRows(d,r).length,0);d.goalies[0].playerId=99;assert.equal(goalieContext.verifiedGoalieRows(d,r).length,1);});
test('goalie directory rejects a player absent from goalie roster and unknown club',()=>{const [d,r]=directoryFixture();r.teams.stars.goalies=[];d.goalies[1].team='XXX';assert.equal(goalieContext.verifiedGoalieRows(d,r).length,0);});
test('actual committed goalie catalog matches roster for all 32 clubs',()=>{const d=JSON.parse(fs.readFileSync('nhl_goalies.json','utf8')),r=JSON.parse(fs.readFileSync('nhl_rosters.json','utf8'));const codes=Object.fromEntries(Object.values(r.teams).map(t=>[t.abbrev,'#123']));const ctx=vm.createContext({colors:codes});vm.runInContext(goalieSource,ctx);const rows=ctx.verifiedGoalieRows(d,r);assert.equal(rows.length,d.goalies.length);assert.equal(new Set(rows.map(p=>p.team)).size,32);});
