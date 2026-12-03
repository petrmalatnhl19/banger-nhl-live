import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {init,reserve,simulate,COOLDOWN,WINDOW,inspectShadow,separateMetrics} from './worker.mjs';

function db(path=':memory:') {
  const conn=new DatabaseSync(path);
  const storage={sql:{exec(q,...args){const s=conn.prepare(q);return /^SELECT/i.test(q)?s.all(...args):(s.run(...args),[])}},transactionSync(fn){conn.exec('BEGIN IMMEDIATE');try{const r=fn();conn.exec('COMMIT');return r}catch(e){conn.exec('ROLLBACK');throw e}}};
  init(storage.sql);return {storage,close:()=>conn.close()};
}
const event={id:'1',trusted:true,complete:true,active:false,stale:true};
const NOW=100000000;
test('default disabled',()=>{const {storage,close}=db();assert.equal(reserve(storage,event,NOW,false),'disabled');close()});
test('untrusted incomplete active fresh all blocked',()=>{const {storage,close}=db();for(const change of [{trusted:false},{complete:false},{active:true},{stale:false}])assert.equal(reserve(storage,{...event,...change},NOW,true),'blocked');close()});
test('duplicate cooldown and rolling limit',()=>{const {storage,close}=db();assert.equal(reserve(storage,event,NOW,true),'reserved');assert.equal(reserve(storage,event,NOW,true),'duplicate');assert.equal(reserve(storage,{...event,id:'2'},NOW+1,true),'cooldown');assert.equal(reserve(storage,{...event,id:'2'},NOW+COOLDOWN,true),'reserved');assert.equal(reserve(storage,{...event,id:'3'},NOW+2*COOLDOWN,true),'limit');assert.equal(reserve(storage,{...event,id:'3'},NOW+WINDOW+COOLDOWN,true),'reserved');close()});
test('persistence across restart and uncertain outcome',async()=>{const dir=mkdtempSync(join(tmpdir(),'core43-ledger-'));try{const path=join(dir,'ledger.sqlite');let a=db(path);assert.equal(await simulate(a.storage,event,NOW,true,async()=>{throw Error('timeout')}),'uncertain');a.close();a=db(path);assert.equal(reserve(a.storage,event,NOW+COOLDOWN,true),'duplicate');assert.equal([...a.storage.sql.exec('SELECT outcome FROM attempts')][0].outcome,'uncertain');a.close()}finally{rmSync(dir,{recursive:true})}});
test('concurrent events only one simulated adapter call',async()=>{const {storage,close}=db();let calls=0;const adapter=async()=>{calls++};const result=await Promise.all([simulate(storage,event,NOW,true,adapter),simulate(storage,event,NOW,true,adapter)]);assert.deepEqual(result.sort(),['duplicate','simulated_success']);assert.equal(calls,1);close()});
test('shadow uses only GET and excludes fork runs',async()=>{const r=await inspectShadow(async(url,opts)=>{assert.equal(opts.method,'GET');assert.match(url,/core43-starter-feed/);return {ok:true,json:async()=>({workflow_runs:[{head_branch:'main',head_repository:{full_name:'other/repo'},status:'in_progress'}]})}},NOW);assert.equal(r.state,'no_success');assert.equal(r.dispatch,false)});

const row=(updated_at=new Date(NOW-1000).toISOString())=>({head_branch:'main',head_repository:{full_name:'petrmalatnhl19/banger-nhl-live'},status:'completed',conclusion:'success',updated_at});
const opts={backoffMs:0,timeoutMs:10};
for(const [status,reason] of [[401,'http_401_authentication'],[403,'http_403_forbidden_or_restricted'],[404,'http_404_not_found'],[429,'rate_limited'],[500,'http_5xx'],[503,'http_5xx'],[302,'unexpected_redirect']]){
 test('HTTP '+status,async()=>{let calls=0;const r=await inspectShadow(async()=>{calls++;return new Response(null,{status})},NOW,opts);assert.equal(r.reason,reason);assert.equal(r.http_status,status);assert.equal(r.diagnostic_ok,false);assert.equal(r.dispatch,false);assert.equal(calls,status>=500?2:1)});
}
test('rate limit headers and no retry',async()=>{let calls=0;const r=await inspectShadow(async()=>{calls++;return new Response(null,{status:403,headers:{'x-ratelimit-remaining':'0','x-ratelimit-limit':'60','x-ratelimit-reset':'12345','retry-after':'90'}})},NOW,opts);assert.equal(r.reason,'rate_limited');assert.equal(r.rate_remaining,0);assert.equal(r.retry_after_seconds,90);assert.equal(calls,1)});
test('valid read and optional secret is never in receipt',async()=>{const token='synthetic-secret';const r=await inspectShadow(async(url,o)=>{assert.equal(o.headers.Authorization,'Bearer '+token);assert.equal(o.redirect,'manual');return Response.json({workflow_runs:[row()]})},NOW,{...opts,token});assert.equal(r.diagnostic_ok,true);assert.equal(r.state,'recent_success');assert.equal(r.run_count,1);assert(!JSON.stringify(r).includes(token))});
test('network exceptions never leak and retry is bounded',async()=>{let n=0;const r=await inspectShadow(async()=>{n++;throw Error('synthetic-secret')},NOW,opts);assert.equal(n,2);assert.equal(r.reason,'network_error');assert(!JSON.stringify(r).includes('synthetic-secret'))});
test('timeout aborts and retries once',async()=>{let n=0;const r=await inspectShadow(async(url,o)=>{n++;return new Promise((resolve,reject)=>o.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}))},NOW,opts);assert.equal(n,2);assert.equal(r.reason,'timeout')});
test('invalid JSON',async()=>assert.equal((await inspectShadow(async()=>new Response('bad'),NOW,opts)).reason,'invalid_json'));
test('missing structure',async()=>assert.equal((await inspectShadow(async()=>Response.json({}),NOW,opts)).reason,'unexpected_structure'));
test('empty history',async()=>{const r=await inspectShadow(async()=>Response.json({workflow_runs:[]}),NOW,opts);assert.equal(r.reason,'empty_history');assert.equal(r.diagnostic_ok,false)});
test('stale history is not diagnostic success',async()=>{const r=await inspectShadow(async()=>Response.json({workflow_runs:[row(new Date(NOW-3600000).toISOString())]}),NOW,opts);assert.equal(r.reason,'stale_history');assert.equal(r.diagnostic_ok,false)});
test('retry recovers transient 503',async()=>{let n=0;const r=await inspectShadow(async()=>++n===1?new Response(null,{status:503}):Response.json({workflow_runs:[row()]}),NOW,opts);assert.equal(r.diagnostic_ok,true);assert.equal(n,2)});

test('ledger failure is classified without exposing raw storage error',async()=>{
 const worker=(await import('./worker.mjs')).default;
 const original=globalThis.fetch, logger=console.log;let logged;
 try{
  globalThis.fetch=async()=>Response.json({workflow_runs:[]});
  console.log=value=>{logged=JSON.parse(value)};
  await worker.scheduled({scheduledTime:NOW},{MODE:'shadow',LEDGER:{idFromName(){throw Error('secret-storage-error')}}});
  assert.equal(logged.reason,'ledger_error');assert.equal(logged.diagnostic_ok,false);assert.equal(logged.storage_ok,false);assert.equal(logged.dispatch,false);assert(!JSON.stringify(logged).includes('secret-storage-error'));
 }finally{globalThis.fetch=original;console.log=logger}
});

test('independent metrics distinguish stale history from failed reads',async()=>{
 const {separateMetrics}=await import('./worker.mjs');
 const stale=await inspectShadow(async()=>Response.json({workflow_runs:[row(new Date(NOW-3600000).toISOString())]}),NOW,opts);
 const m=separateMetrics(stale,900002,900250);
 assert.equal(m.github_history_read_ok,true);assert.equal(m.github_history_fresh,false);
 assert.equal(m.slot_ms,900000);assert.equal(m.slot_delay_ms,250);
 assert.equal(m.rotowire_source_age_seconds,null);
 for(const reason of ['ledger_error','rate_limit_backoff'])assert.equal(separateMetrics({reason},NOW,NOW).github_history_read_ok,null);
 const failed=separateMetrics({reason:'http_401_authentication'},NOW,NOW);
 assert.equal(failed.github_history_read_ok,false);assert.equal(failed.github_history_fresh,null);
 const empty=separateMetrics({history_available:true},NOW,NOW);
 assert.equal(empty.github_history_read_ok,true);assert.equal(empty.github_history_fresh,null);
 const fresh=separateMetrics({history_available:true,history_age_ms:1800000},NOW,NOW);
 assert.equal(fresh.github_history_fresh,true);
 assert.equal(separateMetrics({history_available:true,history_age_seconds:1800},NOW,NOW).github_history_fresh,null);
});

test('exact history freshness boundary agrees with diagnostic verdict',async()=>{
 for(const [age,fresh] of [[1799999,true],[1800000,true],[1800001,false],[1800999,false]]){
  const report=await inspectShadow(async()=>Response.json({workflow_runs:[row(new Date(NOW-age).toISOString())]}),NOW,opts);
  const m=separateMetrics(report,NOW,NOW);
  assert.equal(report.history_age_ms,age);
  assert.equal(report.history_age_seconds,Math.floor(age/1000));
  assert.equal(report.diagnostic_ok,fresh);
  assert.equal(m.github_history_fresh,fresh);
  assert.equal(m.github_workflow_recent_success,fresh);
  assert.equal(m.github_history_read_ok,true);
  assert.equal(m.scheduler_tick_observed,true);
  assert.equal(m.import_success,null);
  assert.equal(m.rotowire_source_age_seconds,null);
 }
});

test('current active history does not prove a successful import',async()=>{
 const report=await inspectShadow(async()=>Response.json({workflow_runs:[{...row(),status:'in_progress',conclusion:null}]}),NOW,opts);
 const m=separateMetrics(report,NOW,NOW);
 assert.equal(report.state,'active_or_queued');
 assert.equal(m.github_history_fresh,true);
 assert.equal(m.github_workflow_recent_success,null);
 assert.equal(m.import_success,null);
});
