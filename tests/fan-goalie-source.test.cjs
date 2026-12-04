const test = require('node:test');
const assert = require('node:assert/strict');
const {fanGoalieSource} = require('../fan-goalie-source.js');
const now = Date.parse('2026-12-04T22:00:00Z');
function fixture() {
  const source = 'https://www.rotowire.com/hockey/starting-goalies.php?view=teams';
  const game = {id: 123, gameDate: '2026-12-04', startTimeUTC: '2026-12-05T01:00:00Z', homeTeam:{abbrev:'AAA'},awayTeam:{abbrev:'BBB'}};
  const row = {gameId:123, team:'AAA',opponent:'BBB',date:game.gameDate,goalie:'Example',status:'confirmed',source};
  return [game,'AAA',{checkedAt:'2026-12-04T21:59:00Z',source,matches:[row]}, {updatedAt:'2026-12-04T21:59:30Z',games:[{...row,status:'projected'}]}, {goalies:['Example']},{},now];
}
test('source status separate from validated status',()=>{const f=fixture();assert.equal(fanGoalieSource(...f).sourceStatus,'confirmed');assert.equal(f[3].games[0].status,'projected');});
test('reject stale source',()=>{const f=fixture();f[6]+=3600000;assert.equal(fanGoalieSource(...f),null);});
test('reject conflicts',()=>{const f=fixture();f[5].conflicts=[{team:'AAA',gameId:123}];assert.equal(fanGoalieSource(...f),null);});
test('reject identity mismatch',()=>{const f=fixture();f[4].goalies=['Other'];assert.equal(fanGoalieSource(...f),null);});
test('reject duplicates',()=>{const f=fixture();f[2].matches.push(f[2].matches[0]);assert.equal(fanGoalieSource(...f),null);});
test('reject wrong game',()=>{const f=fixture();f[0].id=456;assert.equal(fanGoalieSource(...f),null);});
test('reject started game',()=>{const f=fixture();f[0].startTimeUTC='2026-12-04T21:00:00Z';assert.equal(fanGoalieSource(...f),null);});
