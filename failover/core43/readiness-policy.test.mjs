import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assessReadiness} from './readiness-policy.mjs';
const now=10000000;
const source={supabase_ok:true,source_fresh:false,supabase_checked_ms:now};
const execution={execution_verified:true,active_or_queued:false,history_checked_ms:now,last_execution_ms:now-3600000,last_schedule_created_ms:now-3600000};
const input={source,execution,scheduledMs:now,checkedMs:now,now};
test('candidate is diagnostic only',()=>assert.deepEqual(assessReadiness(input),{reason:'candidate',would_dispatch:true,dispatch:false,evidence_trusted:false}));
test('recent execution or schedule blocks, independently',()=>{
 assert.equal(assessReadiness({...input,execution:{...execution,last_execution_ms:now}}).reason,'execution_recent');
 assert.equal(assessReadiness({...input,execution:{...execution,last_schedule_created_ms:now}}).reason,'schedule_recent');
});
test('unknown, stale, active or fresh inputs cannot authorize',()=>{
 for(const patch of [{source:{...source,supabase_ok:false}},{source:{...source,source_fresh:true}},{execution:{...execution,execution_verified:false}},{execution:{...execution,active_or_queued:true}},{execution:{...execution,history_checked_ms:now-600000}},{execution:{...execution,last_schedule_created_ms:null}},{scheduledMs:now+1}]){
  const r=assessReadiness({...input,...patch});assert.equal(r.would_dispatch,false);assert.equal(r.dispatch,false);
 }
});
