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
