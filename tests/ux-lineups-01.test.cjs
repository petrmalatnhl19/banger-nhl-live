const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');const nav=html.split('<nav class="match-tabs"')[1]?.split('</nav>')[0]||'';
test('separate official and projected lineup tabs',()=>{assert.ok(nav.includes('data-match-tab="actual-lineups"'));assert.ok(nav.includes('data-match-tab="lineups"'));assert.ok(html.includes('data-match-pane="actual-lineups"'));assert.ok(html.includes('data-match-pane="lineups"'));assert.ok(html.includes('id="actualLineups"'));assert.ok(html.includes('id="lineupProjection"'))});
test('commentary moved to More',()=>{const menu=nav.split('id="matchMoreMenu"')[1]||'';assert.ok(menu.includes('data-match-tab="commentary"'));assert.ok(html.includes("['commentary','players','penalties'].includes(selected)"))});
test('actual rosters sourced from official boxscore, not projection',()=>{assert.ok(html.includes("const actualRoot=$('actualLineups')"));assert.ok(html.includes('d.playerByGameStats?.[key]'));assert.ok(html.includes('Seznam nemusí odpovídat přesným kombinacím útoků'))});

const vm=require('node:vm');
const finalHelpers=html.slice(html.indexOf('function finalBoxscoreGoalies('),html.indexOf('async function showActualGameGoalies('));
const finalContext=vm.createContext({});vm.runInContext(finalHelpers,finalContext);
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
 const source=html.match(/btn\.onclick=(event=>\{[^\n]*?sync\(\)\});nav\.appendChild\(btn\)/)?.[1];
 assert.ok(source,'team switch handler found');
 const arena={dataset:{},querySelector:selector=>selector==='#actualGameGoalies'?{dataset:{finalBoxscore:'true'}}:null};
 let stopped=0,synced=0;
 const handler=vm.runInNewContext('('+source+')',{arena,ab:'VAN',sync:()=>synced++});
 handler({stopPropagation:()=>stopped++});
 assert.equal(stopped,1);assert.equal(synced,1);assert.equal(arena.dataset.lineupSelected,'VAN');
});
