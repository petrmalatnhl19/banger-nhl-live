import test from 'node:test';
import assert from 'node:assert/strict';
import {JOBS,REPO} from './policy.mjs';
import {controlledTick} from './controlled-tick.mjs';
import integrated,{integratedTick,createSender,PublicNHLCoordinator} from './integrated-worker.mjs';
import {dispatchRequest} from './dispatch-pilot.mjs';
import {metadataFixture} from './metadata-fixture.mjs';

const NOW=Date.parse('2026-12-09T15:00:00Z'),MIN=60000,MAIN='a'.repeat(40);
const stamp=m=>new Date(NOW-m*MIN).toISOString();
const obs=()=>({main:MAIN,complete:true,active:Object.fromEntries(Object.keys(JOBS).map(k=>[k,false])),
  latest:Object.fromEntries(Object.keys(JOBS).map(k=>[k,null])),
  snapshots:{basic:stamp(35),season:stamp(10),historical:stamp(20)},prs:[]});
function fixture(overrides={}){
  const calls=[];let current=null;
  const ledger={getState:()=>({current}),reserve(r){calls.push('reserve');if(current)return false;current={...r,status:'reserved'};return true;},
    acknowledge(r){calls.push('ack');current={...r};return true;},reconcile(run,actor,now){calls.push(['reconcile',run.id,actor,now]);return {status:'closed'};}};
  return {calls,ledger,args:{authorization:{mode:'controlled',enabled:true,approved:true,nativeSchedulesDisabled:true,actorId:1234},
    ledger,firstObservation:obs(),firstObservedAt:NOW,observe:async()=>{calls.push('observe');return obs()},
    readRun:async(id)=>{calls.push('readRun');return {id}},
    send:async(req)=>{calls.push(req);return {status:200,json:async()=>({workflow_run_id:123})}},
    clock:()=>NOW,...overrides}};
}
test('controlled integration uses second observation, reserves before sending and records receipt',async()=>{
  const f=fixture();assert.deepEqual(await controlledTick(f.args),{status:'acknowledged',runId:123});
  assert.deepEqual(f.calls,['observe','reserve',dispatchRequest('basic'),'ack']);
  assert.equal(f.ledger.getState().current.runId,123);
});
test('existing acknowledged attempt reconciles without new dispatch',async()=>{
  const f=fixture();await controlledTick(f.args);f.calls.length=0;
  assert.equal((await controlledTick(f.args)).status,'closed');
  assert.deepEqual(f.calls,['readRun',['reconcile',123,1234,NOW]]);
});
test('uncertain request remains locked on following tick',async()=>{
  const f=fixture({send:async()=>{throw Error('timeout')}});
  assert.equal((await controlledTick(f.args)).status,'uncertain');
  f.calls.length=0;assert.equal((await controlledTick(f.args)).reason,'unresolved_reservation');assert.deepEqual(f.calls,[]);
});
test('missing authorization and stale first observation perform no network or writes',async()=>{
  for(const patch of [{authorization:{mode:'shadow'}},{firstObservedAt:NOW-2*MIN}]){
    const f=fixture(patch);assert.equal((await controlledTick(f.args)).status,'blocked');assert.deepEqual(f.calls,[]);
  }
});
test('changed main or second observation blocks dispatch',async()=>{
  for(const next of [{...obs(),main:'b'.repeat(40)},{...obs(),active:{...obs().active,basic:true}}]){
    const f=fixture({observe:async()=>next});assert.equal((await controlledTick(f.args)).reason,'observation_changed');assert.deepEqual(f.calls,[]);
  }
});
test('second observation error cannot reserve or dispatch',async()=>{
  const f=fixture({observe:async()=>{throw Error('unavailable')}});await assert.rejects(controlledTick(f.args),/unavailable/);assert.deepEqual(f.calls,[]);
});
test('reservation denial never POSTs',async()=>{
  const f=fixture();f.ledger.reserve=()=>false;assert.equal((await controlledTick(f.args)).reason,'unresolved_reservation');assert.deepEqual(f.calls,['observe']);
});
test('sender only transmits exact allowlisted request and never follows redirects',async()=>{
  const calls=[];const send=createSender('test-write-token',async(url,init)=>{calls.push({url,init});return {status:200}});
  await send(dispatchRequest('review'));assert.equal(calls[0].init.redirect,'manual');assert.equal(calls[0].init.method,'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body),{ref:'main',inputs:{merge:true}});
  for(const altered of [{url:'https://example.test/dispatch'},{body:{ref:'other',inputs:{merge:true}}},{method:'GET'}])
    await assert.rejects(send({...dispatchRequest('review'),...altered}),/unapproved_dispatch/);
  assert.equal(calls.length,1);
});
test('default disabled, controlled flags missing, and identical secrets all block',async()=>{
  const noNetwork=()=>{throw Error('unexpected network')};
  assert.equal((await integratedTick({MODE:'disabled'},NOW,{clock:()=>NOW,fetcher:noNetwork})).reason,'disabled');
  const env={MODE:'controlled',PUBLIC_NHL_DISPATCH_ENABLED:'yes',PUBLIC_NHL_PILOT_POLICY:'public-nhl-pilot-v1',
    PUBLIC_NHL_NATIVE_SCHEDULES_DISABLED:'yes',GITHUB_DISPATCH_ACTOR_ID:'1234',GITHUB_READ_TOKEN:'same',GITHUB_DISPATCH_TOKEN:'same',GITHUB_PUBLIC_CHECKS_TOKEN:'checks'};
  assert.equal((await integratedTick(env,NOW,{clock:()=>NOW,fetcher:noNetwork})).reason,'authorization_required');
  assert.equal((await integratedTick({...env,GITHUB_DISPATCH_TOKEN:'different'},NOW,{clock:()=>NOW,fetcher:noNetwork})).reason,'missing_coordinator');
  assert.equal(integrated.fetch().status,404);
});
test('outer controlled tick forwards only internal projected observation, no POST to GitHub',async()=>{
  const calls=[];const env={MODE:'controlled',PUBLIC_NHL_DISPATCH_ENABLED:'yes',PUBLIC_NHL_PILOT_POLICY:'public-nhl-pilot-v1',
    PUBLIC_NHL_NATIVE_SCHEDULES_DISABLED:'yes',GITHUB_DISPATCH_ACTOR_ID:'1234',GITHUB_READ_TOKEN:'read',GITHUB_DISPATCH_TOKEN:'write',GITHUB_PUBLIC_CHECKS_TOKEN:'checks',
    PUBLIC_NHL_COORDINATOR:{idFromName(name){assert.equal(name,'public-nhl-v1');return name},get(){return {fetch:async(url,init)=>{
      assert.equal(url,'https://public-nhl-coordinator.invalid/tick');const body=JSON.parse(init.body);
      assert.equal(body.firstObservation.main,MAIN);assert.equal(body.firstObservedAt,NOW);
      assert.ok(!init.body.includes('test-secret'));return Response.json({status:'blocked',reason:'test_only'});
    }}}}};
  const compact=metadataFixture(obs().snapshots);
  const fetcher=async(url,init)=>{assert.equal(init.method,'GET');calls.push(url);let data;
    if(url.endsWith('/branches/main'))data={commit:{sha:MAIN}};
    else if(url.includes('/actions/workflows/')||url.includes('/actions/runs?'))data={total_count:0,workflow_runs:[]};
    else if(url.includes('/contents/data?'))data=compact.directory;
    else if(url.includes('/contents/')){data=compact.payloads[url.split('/contents/')[1].split('?')[0]];assert.ok(data)}
    else if(url.includes('/pulls?'))data=[];else throw Error('unexpected url');
    return {ok:true,status:200,json:async()=>data};};
  const result=await integratedTick(env,NOW,{fetcher,clock:()=>NOW,log:()=>{}});
  assert.equal(result.reason,'test_only');assert.ok(calls.length<50);
});

// Verify test-only entrypoint module linkage before launching the workerd runtime.
test('diagnostic entrypoint imports without network or production credentials',async()=>{
  const diagnostic=await import('./runtime-fixture.mjs');
  assert.equal(typeof diagnostic.default.scheduled,'function');
  assert.equal(typeof diagnostic.default.fetch,'function');
  assert.equal(typeof diagnostic.PublicNHLCoordinator,'function');
});
