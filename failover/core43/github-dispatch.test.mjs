import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dispatchStarter} from './github-dispatch.mjs';
const config={enabled:true,token:'fixture',reservation:{state:'reserved',id:'123'}};
test('disabled and invalid reservations never send',async()=>{
 const fetcher=()=>assert.fail('unexpected network');
 assert.equal((await dispatchStarter(fetcher)).state,'disabled');
 assert.equal((await dispatchStarter(fetcher,{...config,reservation:null})).state,'blocked');
});
test('fixed workflow and main ref; accepted is not completed',async()=>{
 let calls=0;
 const result=await dispatchStarter(async(url,options)=>{
 calls++;assert.equal(url,'https://api.github.com/repos/petrmalatnhl19/banger-nhl-live/actions/workflows/core43-starter-feed.yml/dispatches');
 assert.equal(options.method,'POST');assert.equal(options.redirect,'manual');assert.deepEqual(JSON.parse(options.body),{ref:'main',inputs:{failover_attempt_id:'123'}});
 return {status:204};
 },config);
 assert.deepEqual(result,{state:'accepted',run_id:null});assert.equal(calls,1);
});
test('all ambiguous responses and network errors never retry',async()=>{
 for(const status of [200,401,403,429,500]){
 let calls=0;assert.equal((await dispatchStarter(async()=>{calls++;return {status};},config)).state,'uncertain');assert.equal(calls,1);
 }
 let calls=0;assert.equal((await dispatchStarter(async()=>{calls++;throw Error('offline');},config)).state,'uncertain');assert.equal(calls,1);
});
