import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handleFreshness} from '../../supabase/functions/core43-observer/handler.mjs';
const secret='fixture-only-token-that-is-long-enough-for-tests';
const now=()=>Date.parse('2026-12-04T12:00:00Z');
const row={latest_snapshot:'2026-12-04T11:59:00Z',latest_source_snapshot:'2026-12-04T11:58:00Z',snapshot_count:4};
const req=(token=secret,method='GET')=>new Request('https://example.invalid/observer',{method,headers:{'x-core43-observer-token':token}});
test('unauthorized and non-GET never read database',async()=>{
 for(const [request,status] of [[req('wrong'),401],[req(secret,'POST'),405],[req(''),401]])assert.equal((await handleFreshness(request,{secret,read:()=>assert.fail('read')})).status,status);
});
test('returns only fixed observation projection; never asserts starter import',async()=>{
 const r=await handleFreshness(req(),{secret,read:async()=>[{...row,private_field:'fixture'}],now});
 assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');
 assert.deepEqual(await r.json(),{version:1,checked_ms:now(),latest_snapshot:'2026-12-04T11:59:00.000Z',latest_source_snapshot:'2026-12-04T11:58:00.000Z',snapshot_count:4,import_current:null,evidence_trusted:false});
});
test('invalid rows and unavailable database fail closed',async()=>{
 for(const rows of [[],[row,row],[{...row,latest_source_snapshot:null}],[{...row,latest_snapshot:'2026-12-04T13:00:00Z'}]])assert.equal((await handleFreshness(req(),{secret,read:async()=>rows,now})).status,503);
 assert.equal((await handleFreshness(req(),{secret,read:async()=>{throw Error('fixture');},now})).status,503);
});
