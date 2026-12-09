import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {DispatchLedger} from './dispatch-ledger.mjs';
import {REPO,JOBS} from './policy.mjs';

const NOW=Date.parse('2026-12-09T15:00:00Z'),MIN=60000,MAIN='a'.repeat(40);
const row=()=>({action:'basic',main:MAIN,requestedAt:NOW});
const ack=()=>({...row(),status:'acknowledged',runId:123});
const run=()=>({id:123,repository:{full_name:REPO},head_repository:{full_name:REPO},
  head_branch:'main',head_sha:MAIN,event:'workflow_dispatch',path:'.github/workflows/'+JOBS.basic.file+'@main',
  actor:{id:1234},triggering_actor:{id:1234},run_attempt:1,
  created_at:new Date(NOW).toISOString(),updated_at:new Date(NOW+MIN).toISOString(),
  status:'completed',conclusion:'success'});
function storage(t){
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  return {sql:{exec(q,...args){const s=db.prepare(q);return /^SELECT/i.test(q)?{toArray:()=>s.all(...args)}:s.run(...args)}},
    transactionSync(fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e}}};
}
test('reservation persists across ledger reconstruction; only one action can reserve',t=>{
  const s=storage(t),a=new DispatchLedger(s);assert.equal(a.reserve(row()),true);
  const b=new DispatchLedger(s);assert.equal(b.reserve({...row(),action:'season'}),false);
  assert.equal(b.getState().current.status,'reserved');
});
test('unacknowledged reservation never expires or closes',t=>{
  const l=new DispatchLedger(storage(t));assert.ok(l.reserve(row()));
  assert.equal(l.reserve({...row(),requestedAt:NOW+1000*MIN}),false);
  assert.equal(l.reconcile(run(),1234,NOW+1000*MIN).reason,'missing_acknowledged_reservation');
});
test('acknowledgement must match reservation exactly and cannot overwrite',t=>{
  const l=new DispatchLedger(storage(t));assert.ok(l.reserve(row()));
  assert.equal(l.acknowledge({...ack(),main:'b'.repeat(40)}),false);
  assert.ok(l.acknowledge(ack()));assert.equal(l.acknowledge({...ack(),runId:124}),false);
});
test('nonterminal and mismatched exact run evidence stays locked',t=>{
  const l=new DispatchLedger(storage(t));assert.ok(l.reserve(row()));assert.ok(l.acknowledge(ack()));
  for(const patch of [{id:124},{actor:{id:9}},{triggering_actor:{id:9}},{head_sha:'b'.repeat(40)},
    {path:'.github/workflows/other.yml'},{event:'schedule'},{run_attempt:2},
    {repository:{full_name:'other/repo'}},{head_repository:{full_name:'other/repo'}},
    {status:'in_progress'},{conclusion:null},{created_at:'invalid'}]){
    assert.equal(l.reconcile({...run(),...patch},1234,NOW+2*MIN).status,'blocked');
  }
  assert.equal(l.getState().current.runId,123);
});
test('terminal evidence closes atomically and persists cooldown and history',t=>{
  const s=storage(t),l=new DispatchLedger(s);assert.ok(l.reserve(row()));assert.ok(l.acknowledge(ack()));
  assert.deepEqual(l.reconcile(run(),1234,NOW+2*MIN),{status:'closed',runId:123,conclusion:'success'});
  const restart=new DispatchLedger(s);
  assert.equal(restart.getState().current,null);
  assert.equal(restart.reserve({...row(),requestedAt:NOW+11*MIN}),false);
  const next={...row(),requestedAt:NOW+12*MIN};assert.ok(restart.reserve(next));
  assert.equal(restart.acknowledge({...next,status:'acknowledged',runId:123}),false);
  assert.equal(s.sql.exec('SELECT run_id FROM public_dispatch_history WHERE run_id = ?',123).toArray().length,1);
});
test('failure is closed execution, not publication; cooldown applies',t=>{
  const l=new DispatchLedger(storage(t));assert.ok(l.reserve(row()));assert.ok(l.acknowledge(ack()));
  assert.equal(l.reconcile({...run(),conclusion:'failure'},1234,NOW+2*MIN).conclusion,'failure');
  assert.equal(l.reserve({...row(),requestedAt:NOW+3*MIN}),false);
});
test('invalid reservation rejected with no persisted state',t=>{
  const l=new DispatchLedger(storage(t));assert.equal(l.reserve({...row(),action:'constructor'}),false);
  assert.equal(l.reserve({...row(),requestedAt:NaN}),false);assert.equal(l.getState().current,null);
});
