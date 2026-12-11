const test = require('node:test');
const assert = require('node:assert/strict');
const {fanGoalieSource,fanGoalieText,loadFanGoaliePanel,officialFanGoalie} = require('../fan-goalie-source.js');
const now = Date.parse('2026-12-04T22:00:00Z');
function fixture() {
  const source = 'https://www.rotowire.com/hockey/starting-goalies.php?view=teams';
  const game = {id: 123, gameDate: '2026-12-04', startTimeUTC: '2026-12-05T01:00:00Z', homeTeam:{abbrev:'AAA'},awayTeam:{abbrev:'BBB'}};
  const row = {gameId:123, team:'AAA',opponent:'BBB',date:game.gameDate,startTimeUTC:game.startTimeUTC,goalie:'Example',status:'confirmed',source};
  return [game,'AAA',{checkedAt:'2026-12-04T21:59:00Z',source,matches:[row]}, {updatedAt:'2026-12-04T21:59:30Z',games:[{...row,status:'projected',goalieId:'1234567'}]}, {goalies:['Example'],playerIds:{Example:1234567}},{},now];
}
test('source status separate from validated status',()=>{const f=fixture();const o=fanGoalieSource(...f);assert.equal(o.sourceStatus,'confirmed');assert.equal(o.status,'projected');assert.match(fanGoalieText(o),/start není ověřen/);});
test('explicit evidence required for confirmed display',()=>{const f=fixture();const row=f[3].games[0];row.status='confirmed';assert.equal(fanGoalieSource(...f).status,'projected');row.confirmationBasis='explicit_pregame_report';row.confirmationEvidence='Explicit report';assert.equal(fanGoalieSource(...f).status,'confirmed');assert.match(fanGoalieText(fanGoalieSource(...f)),/potvrzen podle RotoWire/);f[6]+=3600000;assert.doesNotMatch(fanGoalieText(fanGoalieSource(...f)),/potvrzen podle RotoWire/);});
test('reject wrong official goalie ID',()=>{const f=fixture();f[3].games[0].goalieId='123';assert.equal(fanGoalieSource(...f),null);});
test('reject rescheduled game and non-pregame state',()=>{const f=fixture();f[0].startTimeUTC='2026-12-05T02:00:00Z';assert.equal(fanGoalieSource(...f),null);f[0].startTimeUTC=f[2].matches[0].startTimeUTC;f[0].gameState='LIVE';assert.equal(fanGoalieSource(...f),null);});
test('label stale source',()=>{const f=fixture();f[6]+=3600000;assert.match(fanGoalieText(fanGoalieSource(...f)),/Starší údaj/);});
test('label conflicts',()=>{const f=fixture();f[5].conflicts=[{team:'AAA',gameId:123}];assert.match(fanGoalieText(fanGoalieSource(...f)),/rozpor mezi zdroji/);});
test('reject identity mismatch',()=>{const f=fixture();f[4].goalies=['Other'];assert.equal(fanGoalieSource(...f),null);});
test('reject duplicates',()=>{const f=fixture();f[2].matches.push(f[2].matches[0]);assert.equal(fanGoalieSource(...f),null);});
test('reject wrong game',()=>{const f=fixture();f[0].id=456;assert.equal(fanGoalieSource(...f),null);});
test('reject started game',()=>{const f=fixture();f[0].startTimeUTC='2026-12-04T21:00:00Z';assert.equal(fanGoalieSource(...f),null);});
function mockRoot(){const node=()=>({children:[],style:{},appendChild(n){this.children.push(n)},replaceChildren(){this.children=[]}});return {...node(),isConnected:true,ownerDocument:{createElement:node}};}
test('same card in overview and projections without lineup files',async()=>{const f=fixture(),overview=mockRoot(),projection=mockRoot();const files={'rotowire_goalies_diagnostic.json':f[2],'rotowire_goalies.json':f[3],'nhl_rosters.json':{teams:{a:{abbrev:'AAA',...f[4]}}},'starting_goalies.json':f[5]};const read=async path=>files[path];await loadFanGoaliePanel(f[0],overview,read,now);await loadFanGoaliePanel(f[0],projection,read,now,['AAA']);assert.equal(overview.children.length,2);assert.equal(projection.children.length,1);assert.deepEqual(JSON.parse(JSON.stringify(overview.children[1])),JSON.parse(JSON.stringify(projection.children[0])));assert.match(projection.children[0].children[1].textContent,/Example/);});
test('temporary fetch failure can recover on same game object',async()=>{const f=fixture(),root=mockRoot();const files={'rotowire_goalies_diagnostic.json':f[2],'rotowire_goalies.json':f[3],'nhl_rosters.json':{teams:{a:{abbrev:'AAA',...f[4]}}},'starting_goalies.json':f[5]};const old=global.fetch;try{global.fetch=async()=>{throw Error('offline')};await loadFanGoaliePanel(f[0],root,undefined,now,['AAA']);assert.match(root.children[0].children[1].textContent,/Žádný/);global.fetch=async url=>({ok:true,json:async()=>files[url.split('?')[0].slice(2)]});await loadFanGoaliePanel(f[0],root,undefined,now,['AAA']);assert.match(root.children[0].children[1].textContent,/Example/);}finally{global.fetch=old;}});

test('final starter must match exact NHL game, date, side and explicit official flag',()=>{
  const [game]=fixture();
  game.gameState='OFF';
  const player={playerId:42,name:'Example',starter:true};
  const match={gameId:game.id,gameDate:game.gameDate,away:{team:'BBB'},
    home:{team:'AAA',starterVerified:true,startingGoalieId:42,participants:[player]}};
  const audit={source:'official_nhl_final_boxscore',games:[match]};
  assert.equal(officialFanGoalie(game,'AAA',audit)?.playerId,42);
  assert.equal(officialFanGoalie({...game,gameDate:'2026-12-05'},'AAA',audit),null);
  assert.equal(officialFanGoalie({...game,gameState:'FUT'},'AAA',audit),null);
  assert.equal(officialFanGoalie(game,'AAA',{...audit,games:[match,match]}),null);
  assert.equal(officialFanGoalie(game,'AAA',{...audit,games:[{...match,away:{team:'CCC'}}]}),null);
  player.starter=false;
  assert.equal(officialFanGoalie(game,'AAA',audit),null);
});

test('explicit RotoWire news permalink is accepted and bound to the published source',()=>{
  const f=fixture();
  const report='https://www.rotowire.com/hockey/headlines/example-will-start-12345';
  Object.assign(f[2].matches[0],{source:report,confirmationBasis:'explicit_pregame_report',
    confirmationEvidence:'Example will start.'});
  Object.assign(f[3].games[0],{...f[2].matches[0]});
  assert.equal(fanGoalieSource(...f)?.status,'confirmed');
  assert.equal(fanGoalieSource(...f)?.source,report);
  f[3].games[0].status='projected';
  assert.equal(fanGoalieSource(...f)?.source,f[2].source);
  f[3].games[0].source=f[2].source;
  assert.equal(fanGoalieSource(...f),null);
  f[2].matches[0].source=f[3].games[0].source='https://example.com/hockey/headlines/example';
  assert.equal(fanGoalieSource(...f),null);
});

test('ignore a postponed game even when NHL gameState is still FUT',()=>{
  const f=fixture();
  f[0].gameState='FUT';
  f[0].gameScheduleState='PPD';
  assert.equal(fanGoalieSource(...f),null);
  f[0].gameScheduleState='OK';
  assert.equal(fanGoalieSource(...f)?.name,'Example');
});
