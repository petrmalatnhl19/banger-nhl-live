import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Miniflare,Log,LogLevel} from 'miniflare';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=dirname(fileURLToPath(import.meta.url));
const event={id:'1',trusted:true,complete:true,active:false,stale:true};
const tick=100000000;
const config=(path,mode,fetcher)=>({modules:true,modulesRoot:root,scriptPath:join(root,'runtime-fixture.mjs'),compatibilityDate:'2026-07-30',cf:false,log:new Log(LogLevel.DEBUG),
  bindings:{MODE:mode},durableObjects:{LEDGER:{className:'TestLedger',useSQLite:true}},durableObjectsPersist:path,outboundService:fetcher});

test('real local workerd: shadow cron, SQLite reservation concurrency, restart and emergency disable',async()=>{
 const path=await mkdtemp(join(tmpdir(),'core43-workerd-'));let mf;let outbound=0;
 const fetcher=async request=>{outbound++;assert.equal(request.method,'GET');assert.match(request.url,/^https:\/\/api\.github\.com\/repos\/petrmalatnhl19\/banger-nhl-live\/actions\//);return Response.json({workflow_runs:[]})};
 const stub=async()=>{const ns=await mf.getDurableObjectNamespace('LEDGER');return ns.get(ns.idFromName('core43-isolated'))};
 const report=async()=> (await (await stub()).fetch('https://internal.invalid/test-report')).json();
 const reserve=async(e,now,enabled=true)=>(await (await stub()).fetch('https://internal.invalid/test-reserve',{method:'POST',body:JSON.stringify({event:e,now,enabled})})).json();
 try{
  mf=new Miniflare(config(path,'shadow',fetcher));
  assert.equal((await (await mf.getWorker()).scheduled({cron:'*/15 * * * *'})).outcome,'ok');
  assert.equal(outbound,1);assert.equal((await report()).dispatch,false);assert.equal((await report()).reason,'empty_history');assert.equal((await report()).diagnostic_ok,false);assert.equal((await report()).state,'no_success');
  const initial=await report();
  assert.equal((await (await stub()).fetch('https://internal.invalid/shadow',{method:'POST',body:JSON.stringify(initial)})).status,200);
  assert.equal((await (await (await stub()).fetch('https://internal.invalid/test-ticks')).json()).length,1);
  assert.equal((await mf.dispatchFetch('https://example.test/test-reserve',{method:'POST'})).status,404);
  assert.deepEqual((await Promise.all([reserve(event,tick),reserve(event,tick)])).sort(),['duplicate','reserved']);
  assert.equal(await reserve({...event,id:'2'},tick+1),'cooldown');
  assert.equal(await reserve({...event,id:'2'},tick+1800000),'reserved');
  assert.equal(await reserve({...event,id:'3'},tick+3600000),'limit');
  await mf.dispose();mf=null;
  mf=new Miniflare(config(path,'disabled',fetcher));
  assert.equal((await report()).state,'no_success');
  assert.equal((await (await (await stub()).fetch('https://internal.invalid/test-ticks')).json()).length,1);
  assert.equal(await reserve(event,tick+3600000),'duplicate');
  assert.equal(await reserve({...event,id:'4'},tick+3600000,false),'disabled');
  assert.equal((await (await mf.getWorker()).scheduled({cron:'*/15 * * * *'})).outcome,'ok');
  assert.equal(outbound,1);
 }finally{if(mf)await mf.dispose();await rm(path,{recursive:true,force:true})}
});

test('real local workerd: redirect is not followed and only unavailable history is recorded',async()=>{
 const path=await mkdtemp(join(tmpdir(),'core43-workerd-'));let mf;let outbound=0;
 try{
  mf=new Miniflare(config(path,'shadow',async request=>{outbound++;assert.equal(request.method,'GET');return new Response(null,{status:302,headers:{Location:'https://example.invalid/never-follow'}})}));
  assert.equal((await (await mf.getWorker()).scheduled({cron:'*/15 * * * *'})).outcome,'ok');
  const ns=await mf.getDurableObjectNamespace('LEDGER');const stub=ns.get(ns.idFromName('core43-isolated'));
  const receipt=await (await stub.fetch('https://internal.invalid/test-report')).json();
  assert.equal(receipt.state,'history_unavailable');assert.equal(receipt.reason,'unexpected_redirect');assert.equal(receipt.diagnostic_ok,false);assert.equal(receipt.http_status,302);assert.equal(receipt.dispatch,false);
  assert(Number.isSafeInteger(receipt.scheduled_ms));assert(Number.isSafeInteger(receipt.checked_ms));
  const ticks=await (await stub.fetch('https://internal.invalid/test-ticks')).json();
  assert.equal(ticks.length,1);assert.equal(ticks[0].state,'history_unavailable');
  assert.equal(outbound,1);
 }finally{if(mf)await mf.dispose();await rm(path,{recursive:true,force:true})}
});

test('real local workerd: rate-limit backoff persists and suppresses next request',async()=>{
 const path=await mkdtemp(join(tmpdir(),'core43-workerd-'));let mf;let outbound=0;
 const fetcher=async()=>{outbound++;return new Response(null,{status:429,headers:{'retry-after':'3600'}})};
 try{
  mf=new Miniflare(config(path,'shadow',fetcher));
  await (await mf.getWorker()).scheduled({cron:'*/15 * * * *'});
  const ns=await mf.getDurableObjectNamespace('LEDGER');const stub=ns.get(ns.idFromName('core43-isolated'));
  const receipt=await (await stub.fetch('https://internal.invalid/test-report')).json();
  assert.equal(receipt.reason,'rate_limited');assert(receipt.retry_not_before_ms>Date.now());
  await mf.dispose();mf=new Miniflare(config(path,'shadow',fetcher));
  await (await mf.getWorker()).scheduled({cron:'*/15 * * * *'});
  assert.equal(outbound,1);
 }finally{if(mf)await mf.dispose();await rm(path,{recursive:true,force:true})}
});

test('real local workerd: v2 metrics persist alongside unchanged legacy receipts',async()=>{
 const path=await mkdtemp(join(tmpdir(),'core43-workerd-'));let mf;
 const fetcher=async()=>Response.json({workflow_runs:[{head_branch:'main',head_repository:{full_name:'petrmalatnhl19/banger-nhl-live'},status:'completed',conclusion:'success',updated_at:new Date(Date.now()-10000).toISOString()}]});
 const stub=async()=>{const ns=await mf.getDurableObjectNamespace('LEDGER');return ns.get(ns.idFromName('core43-isolated'))};
 const diagnostics=async()=> (await (await stub()).fetch('https://internal.invalid/test-diagnostics')).json();
 try{
  mf=new Miniflare(config(path,'shadow',fetcher));
  const at=Math.floor(Date.now()/900000)*900000-900000;
  const legacy={scheduled_ms:at,checked_ms:at,state:'recent_success',dispatch:false,diagnostic_ok:true,history_age_seconds:1800};
  assert.equal((await (await stub()).fetch('https://internal.invalid/shadow',{method:'POST',body:JSON.stringify(legacy)})).status,200);
  await (await mf.getWorker()).scheduled({cron:'*/15 * * * *'});
  let rows=await diagnostics();
  assert.equal(rows.length,2);
  assert.deepEqual(rows[0].receipt,legacy);
  const receipt=rows[1].receipt;
  assert.equal(receipt.metrics_schema,'core43.shadow.metrics.v2');
  assert.equal(receipt.github_history_read_ok,true);
  assert.equal(receipt.github_history_fresh,true);
  assert.equal(receipt.github_workflow_recent_success,true);
  assert.equal(receipt.scheduler_tick_observed,true);
  assert.equal(receipt.import_success,null);
  assert.equal(receipt.rotowire_source_age_seconds,null);
  assert(Number.isSafeInteger(receipt.history_age_ms));
  assert.equal(receipt.dispatch,false);
  await mf.dispose();mf=new Miniflare(config(path,'disabled',fetcher));
  assert.deepEqual(await diagnostics(),rows);
 }finally{if(mf)await mf.dispose();await rm(path,{recursive:true,force:true})}
});

test('real local workerd: decode deflated receipt without filesystem or network',async()=>{
 const path=await mkdtemp(join(tmpdir(),'core43-workerd-'));let mf;
 try{
  mf=new Miniflare(config(path,'disabled',()=>assert.fail('network')));
  const ns=await mf.getDurableObjectNamespace('LEDGER'),stub=ns.get(ns.idFromName('core43-isolated'));
  const r=await stub.fetch('https://internal.invalid/test-receipt-decoder',{method:'POST',body:'UEsDBBQAAAAIAClvhF0zmjBxDwAAAA0AAAAcAAAAY29yZTQzLWRpc3BhdGNoLXJlY2VpcHQuanNvbqtWKkstKs7Mz1OyMqwFAFBLAQIUAxQAAAAIAClvhF0zmjBxDwAAAA0AAAAcAAAAAAAAAAAAAACAAQAAAABjb3JlNDMtZGlzcGF0Y2gtcmVjZWlwdC5qc29uUEsFBgAAAAABAAEASgAAAEkAAAAAAA=='});
  assert.equal(r.status,200);assert.deepEqual(await r.json(),{version:1});
 }finally{if(mf)await mf.dispose();await rm(path,{recursive:true,force:true})}
});

test('real local workerd: scoped observation augments shadow, never dispatches',async()=>{
 const path=await mkdtemp(join(tmpdir(),'core43-workerd-'));let mf;let outbound=0;
 const token='fixture-only-token-that-is-long-enough-for-tests';
 try{
  const opts=config(path,'shadow',async request=>{
   outbound++;assert.equal(request.method,'GET');
   if(request.url.includes('/functions/v1/core43-observer')){
    assert.equal(request.headers.get('x-core43-observer-token'),token);
    assert.equal(request.headers.get('authorization'),null);
    const now=Date.now();
    return Response.json({version:1,checked_ms:now,latest_snapshot:new Date(now-30000).toISOString(),latest_source_snapshot:new Date(now-60000).toISOString(),snapshot_count:4,import_current:null,evidence_trusted:false});
   }
   assert.match(request.url,/api\.github\.com/);return Response.json({workflow_runs:[]});
  });
  opts.bindings.CORE43_OBSERVER_TOKEN=token;
  mf=new Miniflare(opts);
  await (await mf.getWorker()).scheduled({cron:'*/15 * * * *'});
  const ns=await mf.getDurableObjectNamespace('LEDGER'),stub=ns.get(ns.idFromName('core43-isolated'));
  const r=await (await stub.fetch('https://internal.invalid/test-report')).json();
  assert.equal(outbound,2);assert.equal(r.supabase_observation_ok,true);assert.equal(r.rotowire_source_age_basis,'supabase_observation_view');assert.equal(r.dispatch,false);assert.equal(r.import_success,null);assert.equal(r.evidence_trusted,false);
 }finally{if(mf)await mf.dispose();await rm(path,{recursive:true,force:true})}
});

test('real local workerd: deep shadow inspection with no completed import remains blocked',async()=>{
 const path=await mkdtemp(join(tmpdir(),'core43-workerd-'));let mf;let outbound=0;
 try{
  const opts=config(path,'shadow',async request=>{
   outbound++;assert.equal(request.method,'GET');
   return Response.json({total_count:0,workflow_runs:[]});
  });
  opts.bindings.CORE43_DEEP_OBSERVATION='yes';opts.bindings.GITHUB_HISTORY_TOKEN='fixture';
  mf=new Miniflare(opts);
  await (await mf.getWorker()).scheduled({cron:'*/15 * * * *'});
  const ns=await mf.getDurableObjectNamespace('LEDGER'),stub=ns.get(ns.idFromName('core43-isolated'));
  const r=await (await stub.fetch('https://internal.invalid/test-report')).json();
  assert.equal(outbound,7);assert.equal(r.execution_reason,'no_regular_receipt');assert.equal(r.reconciliation_reason,'no_open_attempt');assert.equal(r.would_dispatch,false);assert.equal(r.dispatch,false);
 }finally{if(mf)await mf.dispose();await rm(path,{recursive:true,force:true})}
});

test('real local workerd: controlled mode remains inert without explicit policy and kill switch',async()=>{
 const path=await mkdtemp(join(tmpdir(),'core43-workerd-'));let mf;let outbound=0;
 try{
  const opts=config(path,'controlled_failover',async()=>{outbound++;assert.fail('unexpected network');});
  mf=new Miniflare(opts);
  await (await mf.getWorker()).scheduled({cron:'*/15 * * * *'});
  const ns=await mf.getDurableObjectNamespace('LEDGER'),stub=ns.get(ns.idFromName('core43-isolated'));
  const r=await stub.fetch('https://internal.invalid/controlled-tick',{method:'POST',body:JSON.stringify({scheduled_ms:Date.now()})});
  assert.equal((await r.json()).reason,'disabled');
  assert.equal((await mf.dispatchFetch('https://example.test/controlled-tick',{method:'POST'})).status,404);
  assert.equal(outbound,0);
 }finally{if(mf)await mf.dispose();await rm(path,{recursive:true,force:true})}
});

test('real local workerd: full controlled tick, concurrency and restart retain one accepted reservation',async()=>{
 const path=await mkdtemp(join(tmpdir(),'core43-workerd-'));let mf;let dispatches=0;
 const now=90000000,created=82800000,repo='petrmalatnhl19/banger-nhl-live';
 const bytes=Buffer.from('UEsDBBQAAAAIAFJ0hF3gIvHOjgAAAN0AAAAbAAAAY29yZTQzLXJlZ3VsYXItcmVjZWlwdC5qc29uTY7NCsMgEIRfJXguxPSP0JcRiVMi6BpczSX03evaHHpa5pvZ2T3Ujsw+kXoN02VQthTErRjvGqAaQmO50k+r++OpTnAGhU7CsIO64mWFqwE9iLegNnhcYR2P0XoSZ0lxCyhwJnKLzNdZ37TWzdlt8M6Ks6TaK4V6YuR/eP6WamlVkCuUTN81GVvKhdXnC1BLAQIUAxQAAAAIAFJ0hF3gIvHOjgAAAN0AAAAbAAAAAAAAAAAAAACAAQAAAABjb3JlNDMtcmVndWxhci1yZWNlaXB0Lmpzb25QSwUGAAAAAAEAAQBJAAAAxwAAAAAA','base64');
 const digest='sha256:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 const run={id:456,run_attempt:1,event:'schedule',status:'completed',conclusion:'success',head_branch:'main',repository:{full_name:repo},head_repository:{full_name:repo},path:'.github/workflows/core43-starter-feed.yml',display_title:'CORE43 starter feed',created_at:new Date(created).toISOString(),run_started_at:new Date(created+2000).toISOString(),updated_at:new Date(created+4000).toISOString()};
 const opts=config(path,'controlled_failover',async request=>{
  const url=new URL(request.url);
  if(url.pathname.endsWith('/dispatches')){dispatches++;assert.equal(request.method,'POST');assert.equal(request.headers.get('authorization'),'Bearer write-fixture');return new Response(null,{status:204});}
  assert.equal(request.method,'GET');
  if(url.pathname.endsWith('/core43-observer'))return Response.json({version:1,checked_ms:now,latest_snapshot:new Date(created).toISOString(),latest_source_snapshot:new Date(created).toISOString(),snapshot_count:4,import_current:null,evidence_trusted:false});
  if(url.pathname.endsWith('/runs'))return Response.json(url.searchParams.has('status')?{total_count:0,workflow_runs:[]}:{total_count:1,workflow_runs:[run]});
  if(url.pathname.endsWith('/attempts/1'))return Response.json(run);
  if(url.pathname.endsWith('/artifacts'))return Response.json({total_count:1,artifacts:[{id:123,name:'core43-regular-receipt-456-1',expired:false,workflow_run:{id:456},digest}]});
  if(url.pathname.endsWith('/zip'))return new Response(null,{status:302,headers:{Location:'https://fixture.blob.core.windows.net/receipt'}});
  assert.equal(url.hostname,'fixture.blob.core.windows.net');assert.equal(request.headers.get('authorization'),null);
  return new Response(bytes);
 });
 Object.assign(opts.bindings,{CORE43_FAILOVER_ENABLED:'yes',CORE43_FAILOVER_POLICY:'core43-pilot-v1',GITHUB_HISTORY_TOKEN:'read-fixture',GITHUB_DISPATCH_TOKEN:'write-fixture',CORE43_DISPATCH_ACTOR_ID:'999',CORE43_OBSERVER_TOKEN:'fixture-only-token-that-is-long-enough-for-tests'});
 const tick=async()=>{const ns=await mf.getDurableObjectNamespace('LEDGER'),stub=ns.get(ns.idFromName('core43-isolated'));return (await stub.fetch('https://internal.invalid/test-controlled-tick',{method:'POST',body:JSON.stringify({now})})).json();};
 try{
  mf=new Miniflare(opts);
  const results=await Promise.all([tick(),tick()]);
  assert.equal(dispatches,1);assert.equal(results.filter(r=>r.reason==='accepted').length,1);
  await mf.dispose();mf=new Miniflare(opts);
  assert.equal((await tick()).dispatch,false);assert.equal(dispatches,1);
 }finally{if(mf)await mf.dispose();await rm(path,{recursive:true,force:true})}
});
