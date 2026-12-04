import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateImportReceipt} from './import-receipt.mjs';
const context={attemptId:'123',runId:'456',runAttempt:'1',startedMs:100,now:200};
const receipt={version:1,attempt_id:'123',run_id:'456',run_attempt:'1',event:'workflow_dispatch',ref:'refs/heads/main',completed_ms:150,validated_count:0,outcome:'no_valid_reports'};
test('zero reports is not verified import',()=>assert.deepEqual(validateImportReceipt(receipt,context),{verified:false,reason:'no_valid_reports'}));
test('submission acknowledgement is not proof of insert',()=>assert.equal(validateImportReceipt({...receipt,validated_count:2,outcome:'submission_acknowledged',inserted_count:null},context).reason,'submission_not_independently_verified'));
test('wrong run or time is rejected',()=>{
 assert.equal(validateImportReceipt({...receipt,run_id:'789'},context).reason,'identity_mismatch');
 assert.equal(validateImportReceipt({...receipt,completed_ms:201},context).reason,'invalid_time');
});
