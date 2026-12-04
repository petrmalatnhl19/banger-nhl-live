import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {initDispatchLedger,coordinateDispatch} from './dispatch-coordinator.mjs';
function storage(){
 const db=new DatabaseSync(':memory:');
 const sql={exec(q,...args){const s=db.prepare(q);return /^SELECT/i.test(q)?s.all(...args):(s.run(...args),[]);}};
 initDispatchLedger(sql);
 return {sql,transactionSync(fn){db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
}
const now=Date.parse('2026-12-04T12:00:00Z');
const observation={id:'123',enabled:true,cloudflare_ok:true,supabase_ok:true,github_rate_limited:false,github_history_read_ok:true,active_or_queued:false,source_fresh:false,import_current:false,scheduled_run_missing:true,evidence_trusted:true,github_checked_ms:now,supabase_checked_ms:now,cloudflare_checked_ms:now,schedule_checked_ms:now};
test('concurrent requests reserve only once; accepted remains blocked',async()=>{
 const s=storage();let calls=0;
 const options={enabled:true,token:'fixture',now,fetcher:async()=>{calls++;return {status:204};}};
 const results=await Promise.all([coordinateDispatch(s,observation,options),coordinateDispatch(s,{...observation,id:'124'},options)]);
 assert.equal(calls,1);assert.deepEqual(results.map(x=>x.state).sort(),['accepted','unresolved_previous_attempt']);
});
test('unknown outcome blocks subsequent request',async()=>{
 const s=storage();let calls=0;
 const options={enabled:true,token:'fixture',now,fetcher:async()=>{calls++;throw Error('offline');}};
 assert.equal((await coordinateDispatch(s,observation,options)).state,'uncertain');
 assert.equal((await coordinateDispatch(s,{...observation,id:'125'},options)).state,'unresolved_previous_attempt');assert.equal(calls,1);
});
test('untrusted evidence and disabled mode never dispatch',async()=>{
 const s=storage();const options={enabled:true,token:'fixture',now,fetcher:()=>assert.fail('network')};
 assert.equal((await coordinateDispatch(s,{...observation,evidence_trusted:false},options)).state,'untrusted_evidence');
 assert.equal((await coordinateDispatch(s,observation,{...options,enabled:false})).state,'disabled');
});
