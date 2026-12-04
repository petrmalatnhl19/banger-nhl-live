import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {COOLDOWN,WINDOW} from './worker.mjs';
import {classify,initSimulation,reserveSimulation,runSimulation,inspectRecovery} from './controlled-simulation.mjs';

const NOW=100000000;
const base={id:'1',enabled:true,cloudflare_ok:true,supabase_ok:true,github_rate_limited:false,github_history_read_ok:true,active_or_queued:false,source_fresh:false,import_current:false,scheduled_run_missing:true,evidence_trusted:true};
const at=(now=NOW)=>({...base,github_checked_ms:now,supabase_checked_ms:now,cloudflare_checked_ms:now,schedule_checked_ms:now});
const ready=at();
function db(path=':memory:'){
 const conn=new DatabaseSync(path);
 const storage={sql:{exec(q,...args){const s=conn.prepare(q);return /^SELECT/i.test(q)?s.all(...args):(s.run(...args),[])}},transactionSync(fn){conn.exec('BEGIN IMMEDIATE');try{const r=fn();conn.exec('COMMIT');return r}catch(e){conn.exec('ROLLBACK');throw e}}};
 initSimulation(storage.sql);return {storage,close:()=>conn.close()};
}
test('all safety conditions fail closed and remain diagnostic',()=>{
 for(const [change,reason] of [[{enabled:false},'disabled'],[{cloudflare_ok:false},'cloudflare_unavailable'],[{cloudflare_ok:null},'cloudflare_unknown'],[{supabase_ok:false},'supabase_unavailable'],[{supabase_ok:null},'supabase_unknown'],[{github_rate_limited:true},'github_rate_limited'],[{github_history_read_ok:false},'github_unavailable'],[{github_history_read_ok:null},'github_unknown'],[{github_rate_limited:null},'github_rate_unknown'],[{active_or_queued:true},'active_or_queued'],[{active_or_queued:null},'queue_unknown'],[{source_fresh:true,import_current:true},'current_import'],[{source_fresh:null},'source_freshness_unknown_or_fresh'],[{import_current:null},'import_state_unknown_or_current'],[{scheduled_run_missing:false},'stale_source_without_missing_run'],[{scheduled_run_missing:null},'schedule_unknown'],[{evidence_trusted:false},'untrusted_evidence']])assert.equal(classify({...ready,...change}),reason);
 assert.equal(classify(ready),'candidate');
});
test('concurrency, replay, cooldown, rolling limit and emergency disable',async()=>{
 const {storage,close}=db();let calls=0;
 try{
  const adapter=async()=>{calls++};
  const pair=await Promise.all([runSimulation(storage,ready,NOW,adapter),runSimulation(storage,ready,NOW,adapter)]);
  assert.deepEqual(pair.map(x=>x.reason).sort(),['duplicate','simulated_success']);assert(pair.every(x=>x.dispatch===false));assert.equal(calls,1);
  assert.equal((await runSimulation(storage,{...ready,id:'2'},NOW+1,adapter)).reason,'cooldown');
  assert.equal((await runSimulation(storage,{...at(NOW+COOLDOWN),id:'2'},NOW+COOLDOWN,adapter)).reason,'simulated_success');
  assert.equal((await runSimulation(storage,{...at(NOW+2*COOLDOWN),id:'3'},NOW+2*COOLDOWN,adapter)).reason,'limit');
  assert.equal((await runSimulation(storage,{...ready,id:'3',enabled:false},NOW+WINDOW+COOLDOWN,adapter)).reason,'disabled');
  assert.equal((await runSimulation(storage,{...at(NOW+WINDOW+COOLDOWN),id:'3'},NOW+WINDOW+COOLDOWN,adapter)).reason,'simulated_success');
  assert.equal(calls,3);
 }finally{close()}
});
test('uncertain or crashed reservation blocks different IDs after restart and after cooldown',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'core43-controlled-'));const path=join(dir,'simulation.sqlite');let a=db(path);
 try{
  assert.equal((await runSimulation(a.storage,ready,NOW,async()=>{throw Error('stub timeout')})).reason,'uncertain');
  a.close();a=db(path);
  assert.equal(reserveSimulation(a.storage,at(NOW+WINDOW),NOW+WINDOW),'duplicate');
  assert.equal(reserveSimulation(a.storage,{...at(NOW+WINDOW),id:'2'},NOW+WINDOW),'unresolved_previous_attempt');
  assert.equal([...a.storage.sql.exec('SELECT outcome FROM simulation_attempts')][0].outcome,'uncertain');
 }finally{a.close();rmSync(dir,{recursive:true})}
 const b=db();try{assert.equal(reserveSimulation(b.storage,ready,NOW),'reserved');assert.equal(reserveSimulation(b.storage,{...at(NOW+WINDOW),id:'2'},NOW+WINDOW),'unresolved_previous_attempt')}finally{b.close()}
});
test('unknown observations never invoke adapter',async()=>{
 const {storage,close}=db();try{const r=await runSimulation(storage,{...ready,source_fresh:null},NOW,async()=>assert.fail('never invoke'));assert.equal(r.dispatch,false);assert.equal(r.reason,'source_freshness_unknown_or_fresh');assert.equal([...storage.sql.exec('SELECT id FROM simulation_attempts')].length,0)}finally{close()}
});
test('active reservation blocks concurrent distinct IDs and backwards clock blocks new requests',async()=>{
 const {storage,close}=db();try{
  let release;let calls=0;
  const pending=runSimulation(storage,ready,NOW,()=>new Promise(resolve=>{calls++;release=resolve}));
  assert.equal((await runSimulation(storage,{...ready,id:'2'},NOW,async()=>assert.fail('never invoke'))).reason,'unresolved_previous_attempt');
  release();assert.equal((await pending).reason,'simulated_success');assert.equal(calls,1);
  assert.equal(reserveSimulation(storage,{...at(NOW-1),id:'3'},NOW-1),'clock_reversed');
 }finally{close()}
});

test('decision timestamps fail closed before reservation or adapter invocation',async()=>{
 const {storage,close}=db();try{
 for(const key of ['github_checked_ms','supabase_checked_ms','cloudflare_checked_ms','schedule_checked_ms']){
  for(const [value,reason] of [[undefined,'missing_decision_time'],[null,'missing_decision_time'],[NOW+1,'future_decision_time'],[NOW-900001,'expired_decision_time']]){
   assert.deepEqual(await runSimulation(storage,{...ready,[key]:value},NOW,async()=>assert.fail('never invoke')),{reason,dispatch:false});
  }
 }
 assert.equal([...storage.sql.exec('SELECT id FROM simulation_attempts')].length,0);
 assert.equal(reserveSimulation(storage,at(NOW-900000),NOW),'reserved');
 }finally{close()}
});

test('recovery evidence never unlocks uncertain attempts',async()=>{
 const {storage,close}=db();try{
  await runSimulation(storage,ready,NOW,async()=>{throw Error('ambiguous')});
  const evidence={...at(NOW+1),attempt_id:'1',history_complete:true,run_found:true,import_found:true,active_or_queued:false};
  for(const [change,reason] of [[{},'completion_evidence_review_required'],[{attempt_id:'2'},'unverified_recovery'],[{history_complete:false},'unverified_recovery'],[{github_checked_ms:NOW-1},'pre_attempt_evidence'],[{run_found:false},'contradictory_recovery'],[{import_found:false,active_or_queued:true},'run_in_progress'],[{import_found:false},'run_without_import_review_required'],[{run_found:false,import_found:false},'absence_not_proof_of_rejection'],[{run_found:null},'unknown_recovery']]){
   assert.deepEqual(inspectRecovery(storage,'1',{...evidence,...change},NOW+1),{reason,retry:false,dispatch:false});
  }
  assert.equal(reserveSimulation(storage,{...at(NOW+WINDOW),id:'2'},NOW+WINDOW),'unresolved_previous_attempt');
  assert.equal([...storage.sql.exec('SELECT outcome FROM simulation_attempts')][0].outcome,'uncertain');
 }finally{close()}
});
