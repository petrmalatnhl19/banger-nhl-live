import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcileDispatch} from './dispatch-reconciliation.mjs';
const now=1000000,id='123';
const storage={sql:{exec:()=>[{id,created:now-1000,outcome:'accepted'}]}};
const e={attempt_id:id,evidence_trusted:true,history_complete:true,github_checked_ms:now,supabase_checked_ms:now,cloudflare_checked_ms:now,schedule_checked_ms:now,active_or_queued:false,run_found:true,run_conclusion:'success',run_id:'456',import_run_id:'456',import_attempt_id:id,import_verified:true,import_completed_ms:now};
test('success without matching import is insufficient',()=>{
 assert.equal(reconcileDispatch(storage,id,{...e,import_run_id:'789'},now).reason,'missing_correlated_import');
});
test('absence and active runs cannot release',()=>{
 assert.equal(reconcileDispatch(storage,id,{...e,run_found:false},now).reason,'absence_not_proof');
 assert.equal(reconcileDispatch(storage,id,{...e,active_or_queued:true},now).reason,'active_or_unknown');
});
test('even correlated completion requires review',()=>{
 assert.deepEqual(reconcileDispatch(storage,id,e,now),{reason:'correlated_completion_requires_review',release:false,retry:false});
});
