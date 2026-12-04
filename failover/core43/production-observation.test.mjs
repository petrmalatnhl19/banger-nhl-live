import {test} from 'node:test';
import assert from 'node:assert/strict';
import {observeFreshness} from './production-observation.mjs';
const now=Date.parse('2026-12-04T12:00:00Z');
const config={apiKey:'fixture',accessToken:'fixture',now,maxAgeMs:900000};
const row={latest_snapshot:'2026-12-04T11:59:00Z',latest_source_snapshot:'2026-12-04T11:58:00Z',snapshot_count:1};
const mock=(rows,status=200)=>async()=>new Response(JSON.stringify(rows),{status});
test('fresh evidence remains observation only',async()=>{
 const result=await observeFreshness(mock([row]),config);
 assert.equal(result.source_fresh,true);assert.equal(result.import_current,null);assert.equal(result.observation_current,true);assert.equal(result.evidence_trusted,false);assert.equal(result.dispatch,false);
});
test('fresh import can contain stale source',async()=>{
 const result=await observeFreshness(mock([{...row,latest_source_snapshot:'2026-12-04T10:00:00Z'}]),config);
 assert.equal(result.source_fresh,false);assert.equal(result.import_current,null);assert.equal(result.observation_current,true);
});
test('invalid or ambiguous evidence blocks',async()=>{
 for(const rows of [[],[row,row],[{...row,latest_snapshot:'2026-12-04T13:00:00Z'}],[{...row,latest_source_snapshot:null}]]){
 const result=await observeFreshness(mock(rows),config);assert.equal(result.supabase_ok,false);assert.equal(result.dispatch,false);
 }
});
test('HTTP and network errors block',async()=>{
 for(const fetcher of [mock([],403),async()=>{throw Error('offline')}]) assert.equal((await observeFreshness(fetcher,config)).supabase_ok,false);
});
test('missing configuration does not fetch',async()=>{
 let called=false;const result=await observeFreshness(async()=>{called=true},{});
 assert.equal(called,false);assert.equal(result.dispatch,false);
});

import {observeViaEndpoint} from './production-observation.mjs';
test('scoped endpoint uses dedicated token only and never trusts observation as import',async()=>{
 const token='fixture-only-token-that-is-long-enough-for-tests';
 const r=await observeViaEndpoint(async(url,options)=>{
  assert.match(url,/\/functions\/v1\/core43-observer$/);
  assert.equal(options.method,'GET');assert.equal(options.redirect,'manual');
  assert.equal(options.headers['x-core43-observer-token'],token);assert.equal(options.headers.Authorization,undefined);assert.equal(options.headers.apikey,undefined);
  return Response.json({...row,version:1,checked_ms:now,import_current:null,evidence_trusted:false});
 },{token,now});
 assert.equal(r.supabase_ok,true);assert.equal(r.import_current,null);assert.equal(r.evidence_trusted,false);
});
test('endpoint cannot assert import or use stale decision clocks',async()=>{
 const token='fixture-only-token-that-is-long-enough-for-tests';
 for(const changes of [{import_current:true},{checked_ms:now-600000},{evidence_trusted:true}]){
 const r=await observeViaEndpoint(async()=>Response.json({...row,version:1,checked_ms:now,import_current:null,evidence_trusted:false,...changes}),{token,now});
 assert.equal(r.supabase_ok,false);
 }
});

test('scoped endpoint rejects redirect without following it',async()=>{
 let calls=0;
 const r=await observeViaEndpoint(async()=>{calls++;return new Response(null,{status:302,headers:{location:'https://example.invalid'}});},{token:'fixture-only-token-that-is-long-enough-for-tests',now});
 assert.equal(calls,1);assert.equal(r.supabase_ok,false);
});
