import test from 'node:test';import assert from 'node:assert/strict';import {normalize,seasonId,fetchReportPage,collect} from '../scripts/refresh-player-stats.mjs';
const a={playerId:1,skaterFullName:'Test Skater',teamAbbrevs:'DAL',gamesPlayed:5,points:7,goals:3,assists:4,shots:20,timeOnIcePerGame:1200,plusMinus:2};
const rt={playerId:1,hits:4,blockedShots:6};const bio={playerId:1,birthCountryCode:'CZE'};
const g={playerId:2,goalieFullName:'Test Goalie',teamAbbrevs:'COL',gamesPlayed:3,wins:2,savePct:.91,goalsAgainstAverage:2.5,shutouts:0};
const gb={playerId:2,birthCountryCode:'CAN'};
const make=(r=rt,b=bio)=>normalize([a],[r],[b],[g],[gb],20262027,new Date('2026-12-08'));
test('season',()=>assert.equal(seasonId(new Date('2026-12-08')),20262027));
test('ID join and metrics',()=>{const d=make();assert.equal(d.skaters[0].hits,4);assert.equal(d.skaters[0].blockedShots,6);assert.equal(d.skaters[0].timeOnIcePerGame,1200);assert.equal(d.skaters[0].country,'CZE');assert.equal(d.goalies[0].savePctg,.91)});
test('missing metrics rejected',()=>assert.throws(()=>make({...rt,blockedShots:null})));
test('missing country rejected',()=>assert.throws(()=>make(rt,{playerId:1})));
test('mismatched player IDs rejected',()=>assert.throws(()=>make({...rt,playerId:3})));

test('official positions preserved and unknown remains null',()=>{assert.equal(normalize([{...a,positionCode:'D'}],[rt],[bio],[g],[gb],20262027).skaters[0].position,'D');assert.equal(make().skaters[0].position,null)});

test('429 respects Retry-After then recovers',async()=>{
 const waits=[];let calls=0;
 const r=await fetchReportPage(async()=>++calls===1?new Response(null,{status:429,headers:{'Retry-After':'2'}}):new Response('{}'), 'https://example.invalid',async ms=>waits.push(ms));
 assert.equal(r.status,200);assert.equal(calls,2);assert.deepEqual(waits,[2000]);
});
test('persistent throttling is bounded',async()=>{
 const waits=[];let calls=0;
 const r=await fetchReportPage(async()=>{calls++;return new Response(null,{status:429})},'https://example.invalid',async ms=>waits.push(ms));
 assert.equal(r.status,429);assert.equal(calls,3);assert.deepEqual(waits,[1000,2000]);
});
test('long Retry-After and permanent errors are not retried',async()=>{
 for(const status of [429,403]){
 let calls=0;const r=await fetchReportPage(async()=>{calls++;return new Response(null,{status,headers:{'Retry-After':'120'}})},'https://example.invalid',async()=>assert.fail('unexpected wait'));
 assert.equal(r.status,status);assert.equal(calls,1);
 }
});

test('collector reports safe HTTP 400 metadata without retry',async()=>{
 let calls=0;
 await assert.rejects(collect(async()=>{calls++;return new Response('invalid filter '+ 'x'.repeat(2000),{status:400})},new Date('2026-12-25')),e=>{
  assert.match(e.message,/skater\/summary HTTP 400 season=20262027 start=0 limit=200 format=text\/plain/);
  assert.ok(!e.message.includes('invalid filter'));assert.ok(e.message.length<300);return true;
 });
 assert.equal(calls,1);
});
