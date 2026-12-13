import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectPregameSchedule} from './pregame-schedule.mjs';
import {dispatchModeEnabled,PREGAME_POLICY_VERSION} from './controlled-tick.mjs';

const game=(id, gameDate, startTimeUTC, overrides={})=>({
  id,gameDate,startTimeUTC,gameScheduleState:'OK',gameState:'FUT',...overrides,
});

test('accepts both NHL dates across Eastern midnight and excludes closed windows and postponed games',async()=>{
  const now=Date.parse('2026-12-14T04:30:00Z');
  const first='2026-12-13',second='2026-12-14';
  const queried=[];
  const mock=async url=>{
    const currentDate=url.split('/').at(-1);
    queried.push(currentDate);
    return Response.json({currentDate,games:currentDate===first?[]:[
      game(1,second,'2026-12-14T05:30:00Z'),
      game(2,second,'2026-12-14T05:15:00Z'),
      game(3,second,'2026-12-14T05:30:00Z',{gameScheduleState:'PPD'}),
      game(4,second,'2026-12-14T06:16:00Z'),
      game(5,second,'2026-12-14T05:20:00Z',{gameState:'PRE'}),
    ]});
  };
  assert.deepEqual((await inspectPregameSchedule(mock,now)).map(row=>row.id),[5,1]);
  assert.deepEqual(queried,[first,second]);
});

test('fails closed on a response for the wrong date or an unavailable date',async()=>{
  const now=Date.parse('2026-12-14T04:30:00Z');
  assert.equal(await inspectPregameSchedule(async()=>Response.json({currentDate:'2026-12-12', games:[]}),now),null);
  assert.equal(await inspectPregameSchedule(async()=>new Response('',{status:503}),now),null);
});

test('pregame policy additionally requires its own kill switch',()=>{
  const env={MODE:'controlled_failover',CORE43_FAILOVER_ENABLED:'yes',CORE43_FAILOVER_POLICY:PREGAME_POLICY_VERSION};
  assert.equal(dispatchModeEnabled(env),false);
  assert.equal(dispatchModeEnabled({...env,CORE43_PREGAME_ENABLED:'yes'}),true);
  assert.equal(dispatchModeEnabled({...env,CORE43_PREGAME_ENABLED:'yes',CORE43_FAILOVER_ENABLED:'no'}),false);
});
