import test from 'node:test';
import assert from 'node:assert/strict';
import {REPO,ACTIVE} from './policy.mjs';
import {WORKFLOW,INTERVAL_MS,planRotowireRefresh,rotowireRefreshTick,createRotowireSender} from './rotowire-refresh.mjs';

const NOW=Date.parse('2026-12-17T19:00:00Z'),MIN=60000,ACTOR=5678,ID=101;
const iso=t=>new Date(t).toISOString();
const attempt=String(NOW);
const run=(patch={})=>({id:ID,repository:{full_name:REPO},head_repository:{full_name:REPO},head_branch:'main',
  path:'.github/workflows/'+WORKFLOW,event:'schedule',status:'completed',conclusion:'success',
  created_at:iso(NOW-26*MIN),updated_at:iso(NOW-25*MIN),...patch});
const correlated=(patch={})=>run({id:202,event:'workflow_dispatch',display_title:'RotoWire scheduler '+attempt,
  actor:{id:ACTOR},triggering_actor:{id:ACTOR},run_attempt:1,
  created_at:iso(NOW),updated_at:iso(NOW),...patch});
const list=rows=>({total_count:rows.length,workflow_runs:rows});
function fixture({latest=run(),activity=null,response=200,lookup=correlated(),recent=[],malformed=false,fail=false}={}){
  const calls=[],writes=[],sends=[];
  let stored;
  const storage={
    async get(){return stored===undefined?undefined:structuredClone(stored);},
    async put(key,value){assert.equal(key,'rotowire-refresh-v1');stored=structuredClone(value);writes.push(stored);}
  };
  const read=async path=>{
    calls.push(path);
    if(fail)throw Error('offline fixture');
    if(path==='/actions/runs/202')return lookup;
    assert.ok(path.startsWith('/actions/workflows/'+WORKFLOW+'/runs?branch=main&per_page='));
    if(path.includes('&status=')){
      if(malformed)return {total_count:1,workflow_runs:[]};
      return list(path.endsWith('='+activity)?[run({status:activity,conclusion:null})]:[]);
    }
    return list(path.endsWith('30')?recent:latest?[latest]:[]);
  };
  const send=async value=>{
    assert.equal(stored.pending.attemptId,value,'reservation before dispatch');
    sends.push(value);
    if(response==='error')throw Error('network unknown');
    return response===200?Response.json({workflow_run_id:202}):new Response(null,{status:response});
  };
  const tick=(now=NOW)=>rotowireRefreshTick({read,send,storage,actorId:ACTOR,scheduledTime:now,clock:()=>now});
  return {calls,writes,sends,storage,read,tick};
}

test('overdue successful run is only an execution signal, not fresh source evidence',async()=>{
  const f=fixture(),p=await planRotowireRefresh(f.read,NOW);
  assert.equal(p.due,true);assert.equal(p.dispatch,false);assert.equal(p.sourceFreshnessVerified,false);
  assert.equal(f.calls.length,1+ACTIVE.length);assert.equal(f.sends.length,0);
});
test('recent execution does not issue extra activity reads',async()=>{
  const f=fixture({latest:run({updated_at:iso(NOW-2*MIN)})});
  assert.equal((await f.tick()).reason,'recent_execution');
  assert.equal(f.calls.length,1);assert.equal(f.sends.length,0);
});
test('queued or running work blocks recovery, including nonlatest active work',async()=>{
  for(const status of ACTIVE){
    const f=fixture({activity:status});
    assert.equal((await f.tick()).reason,'workflow_active');assert.equal(f.sends.length,0);
  }
  const f=fixture({latest:run({status:'in_progress',conclusion:null})});
  assert.equal((await f.tick()).reason,'workflow_active');
});
test('malformed, incomplete, empty, foreign or unavailable history fails closed',async()=>{
  for(const opts of [{malformed:true},{latest:null},{latest:run({head_branch:'other'})},
    {latest:run({path:'.github/workflows/other.yml'})},{latest:run({updated_at:iso(NOW+1)})},{fail:true}]){
    const f=fixture(opts);
    assert.notEqual((await f.tick()).due,true);
    assert.equal(f.sends.length,0);assert.equal(f.writes.length,0);
  }
});
test('reservation precedes one dispatch; completion and cooldown prevent replay',async()=>{
  const f=fixture();
  const first=await f.tick();assert.equal(first.reason,'dispatch_acknowledged');assert.equal(first.runId,202);
  assert.equal((await f.tick()).reason,'dispatch_completed');
  assert.equal((await f.tick(NOW+5*MIN)).reason,'dispatch_cooldown');
  assert.equal(f.sends.length,1);assert.equal(f.writes[0].pending.runId,null);
});
test('204 and uncertain transport are not blindly retried',async()=>{
  for(const response of [204,429,503,'error']){
    const f=fixture({response});
    assert.equal((await f.tick()).reason,'dispatch_unconfirmed');
    assert.equal((await f.tick(NOW+INTERVAL_MS)).reason,'dispatch_unconfirmed');
    assert.equal(f.sends.length,1);
  }
});
test('uncertain response is reconciled through unique exact correlation',async()=>{
  const f=fixture({response:204,recent:[correlated()]});
  assert.equal((await f.tick()).reason,'dispatch_unconfirmed');
  assert.equal((await f.tick(NOW+5*MIN)).reason,'dispatch_completed');
  assert.equal(f.sends.length,1);
});
test('foreign actor or ambiguous correlated runs cannot release reservation',async()=>{
  const foreign=correlated({actor:{id:ACTOR+1}});
  for(const recent of [[foreign],[correlated(),correlated({id:203})]]){
    const f=fixture({response:204,recent});
    await f.tick();
    assert.equal((await f.tick(NOW+5*MIN)).reason,'dispatch_unconfirmed');
    assert.equal(f.sends.length,1);
  }
});
test('acknowledged running import remains reserved',async()=>{
  const f=fixture({lookup:correlated({status:'in_progress',conclusion:null})});
  await f.tick();
  assert.equal((await f.tick(NOW+5*MIN)).reason,'dispatch_running');
  assert.equal(f.sends.length,1);
});
test('delayed tick and invalid actor do not dispatch',async()=>{
  const f=fixture();
  const common={read:f.read,storage:f.storage,send:()=>{throw Error('must not dispatch')},clock:()=>NOW};
  assert.equal((await rotowireRefreshTick({...common,actorId:ACTOR,scheduledTime:NOW-6*MIN})).reason,'invalid_tick');
  assert.equal((await rotowireRefreshTick({...common,actorId:0,scheduledTime:NOW})).reason,'invalid_tick');
  assert.equal(f.calls.length,0);
});
test('transport can only dispatch the fixed workflow on main',async()=>{
  const requests=[];
  const send=createRotowireSender('fixture-only',async (url,options)=>{
    requests.push({url,options});return Response.json({workflow_run_id:202});
  });
  await send(attempt);
  assert.equal(requests[0].url,'https://api.github.com/repos/'+REPO+'/actions/workflows/'+WORKFLOW+'/dispatches');
  assert.deepEqual(JSON.parse(requests[0].options.body),{ref:'main',inputs:{scheduler_attempt_id:attempt}});
  assert.equal(requests[0].options.redirect,'manual');
  await assert.rejects(send('../other-workflow'));
  assert.equal(requests.length,1);
});
