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
