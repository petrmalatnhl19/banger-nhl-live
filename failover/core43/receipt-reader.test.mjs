import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findReceiptArtifact} from './receipt-reader.mjs';
const config={token:'fixture',runId:'456',runAttempt:'1'};
const artifact={id:123,name:'core43-dispatch-receipt-456-1',expired:false,workflow_run:{id:456},digest:'sha256:'+'a'.repeat(64)};
const mock=(artifacts,total_count=artifacts.length)=>async()=>new Response(JSON.stringify({artifacts,total_count}));
test('matching metadata does not prove receipt contents',async()=>{
 const r=await findReceiptArtifact(mock([artifact]),config);assert.equal(r.ok,true);assert.equal(r.verified,false);
});
test('incomplete and ambiguous history blocks',async()=>{
 assert.equal((await findReceiptArtifact(mock([artifact],2),config)).reason,'incomplete_history');
 assert.equal((await findReceiptArtifact(mock([artifact,artifact]),config)).reason,'missing_or_ambiguous_receipt');
});
test('expired or wrong run metadata blocks',async()=>{
 for(const a of [{...artifact,expired:true},{...artifact,workflow_run:{id:999}}])assert.equal((await findReceiptArtifact(mock([a]),config)).reason,'invalid_metadata');
});

import {readVerifiedReceipt} from './receipt-reader.mjs';
import {deflateRawSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {decodeReceiptZip} from './receipt-zip.mjs';
const ctx={...config,attemptId:'123',actorId:'999',startedMs:1000,now:5000};
const record={version:1,attempt_id:'123',run_id:'456',run_attempt:'1',event:'workflow_dispatch',ref:'refs/heads/main',completed_ms:3000,validated_count:0,inserted_count:null,outcome:'no_valid_reports'};
function zip(record,method=8,kind='dispatch'){
 const name=Buffer.from('core43-'+kind+'-receipt.json'),plain=Buffer.from(JSON.stringify(record)),packed=method===8?deflateRawSync(plain):plain;
 let crc=0xffffffff;
 for(const b of plain){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 crc=(crc^0xffffffff)>>>0;
 const local=Buffer.alloc(30),central=Buffer.alloc(46),end=Buffer.alloc(22);
 local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(method,8);local.writeUInt32LE(crc,14);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(plain.length,22);local.writeUInt16LE(name.length,26);
 central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(method,10);central.writeUInt32LE(crc,16);central.writeUInt32LE(packed.length,20);central.writeUInt32LE(plain.length,24);central.writeUInt16LE(name.length,28);
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(46+name.length,12);end.writeUInt32LE(30+name.length+packed.length,16);
 return Buffer.concat([local,name,packed,central,name,end]);
}
const run={id:456,run_attempt:1,repository:{full_name:'petrmalatnhl19/banger-nhl-live'},head_repository:{full_name:'petrmalatnhl19/banger-nhl-live'},path:'.github/workflows/core43-starter-feed.yml',head_branch:'main',event:'workflow_dispatch',display_title:'CORE43 failover 123',actor:{id:999},triggering_actor:{id:999},status:'completed',conclusion:'success',created_at:new Date(1000).toISOString(),run_started_at:new Date(2000).toISOString(),updated_at:new Date(4000).toISOString()};
function network({runData=run,bytes=zip(record),digest,kind='dispatch',location='https://fixture.blob.core.windows.net/receipt'}={}){
 return async(url,options)=>{
  if(url.endsWith('/attempts/1'))return Response.json(runData);
  if(url.endsWith('?per_page=100'))return Response.json({total_count:1,artifacts:[{...artifact,name:'core43-'+kind+'-receipt-456-1',digest:digest??'sha256:'+createHash('sha256').update(bytes).digest('hex')}]});
  if(url.endsWith('/zip'))return new Response(null,{status:302,headers:{location}});
  assert.equal(url,location);assert.equal(options.headers,undefined);assert.equal(options.redirect,'manual');
  return new Response(bytes);
 };
}
test('stored and deflated receipt decode',async()=>{for(const m of [0,8])assert.deepEqual(await decodeReceiptZip(zip(record,m)),record);});
test('verified receipt closes execution but does not prove new data',async()=>{const r=await readVerifiedReceipt(network(),ctx);assert.equal(r.ok,true);assert.equal(r.execution_completed,true);assert.equal(r.new_data_verified,false);});
test('wrong actor, title and run attempt rejected',async()=>{
 for(const runData of [{...run,actor:{id:1}},{...run,display_title:'CORE43 starter feed'},{...run,run_attempt:2}])assert.equal((await readVerifiedReceipt(network({runData}),ctx)).reason,'run_identity_or_status');
});
test('digest mismatch and unexpected redirect rejected',async()=>{
 assert.equal((await readVerifiedReceipt(network({digest:'sha256:'+'a'.repeat(64)}),ctx)).reason,'digest_mismatch');
 assert.equal((await readVerifiedReceipt(network({location:'https://example.com/receipt'}),ctx)).reason,'invalid_redirect');
});
test('invalid archive and invalid receipt blocked',async()=>{
 assert.equal((await readVerifiedReceipt(network({bytes:Buffer.from('bad')}),ctx)).ok,false);
 assert.equal((await readVerifiedReceipt(network({bytes:zip({...record,attempt_id:'124'})}),ctx)).ok,false);
});

import {DatabaseSync} from 'node:sqlite';
import {initDispatchLedger,coordinateDispatch} from './dispatch-coordinator.mjs';
import {verifyAndCloseAttempt} from './dispatch-reconciliation.mjs';
test('durable attempt closes exactly once after verified receipt and enforces cooldown',async()=>{
 const db=new DatabaseSync(':memory:');
 const sql={exec(q,...args){const s=db.prepare(q);return /^SELECT/i.test(q)?s.all(...args):(s.run(...args),[]);}};
 const storage={sql,transactionSync(fn){db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
 initDispatchLedger(sql);
 sql.exec('INSERT INTO dispatch_attempts VALUES (?, ?, ?)','123',1000,'uncertain');
 const args={id:'123',runId:'456',runAttempt:'1',actorId:'999',token:'fixture',now:5000};
 const results=await Promise.all([verifyAndCloseAttempt(storage,network(),args),verifyAndCloseAttempt(storage,network(),args)]);
 assert.equal(results.filter(r=>r.release).length,1);
 assert.equal(sql.exec('SELECT outcome FROM dispatch_attempts')[0].outcome,'completed_no_valid_reports');
 assert.equal(sql.exec('SELECT run_id FROM verified_dispatch_receipts').length,1);
 const now=5001;
 const observation={id:'124',enabled:true,cloudflare_ok:true,supabase_ok:true,github_rate_limited:false,github_history_read_ok:true,active_or_queued:false,source_fresh:false,import_current:false,scheduled_run_missing:true,evidence_trusted:true,github_checked_ms:now,supabase_checked_ms:now,cloudflare_checked_ms:now,schedule_checked_ms:now};
 assert.equal((await coordinateDispatch(storage,observation,{enabled:true,token:'fixture',now,fetcher:()=>assert.fail('network')})).state,'cooldown');
});

test('ordinary schedule receipt proves execution only and cannot close a failover attempt',async()=>{
 const regular={...record,attempt_id:null,event:'schedule'};
 const runData={...run,event:'schedule',display_title:'CORE43 starter feed'};
 const fetcher=network({runData,bytes:zip(regular,8,'regular'),kind:'regular'});
 const result=await readVerifiedReceipt(fetcher,{...ctx,attemptId:null,event:'schedule'});
 assert.equal(result.ok,true);assert.equal(result.new_data_verified,false);
 assert.equal((await readVerifiedReceipt(fetcher,ctx)).ok,false);
});

import {inspectImportExecution} from './import-execution-observation.mjs';
test('consolidated observation obtains actual ordinary execution, not data verification',async()=>{
 const regular={...record,attempt_id:null,event:'schedule'};
 const runData={...run,event:'schedule',display_title:'CORE43 starter feed'};
 const offset=86400000;
 const adjusted={...runData,created_at:new Date(offset+1000).toISOString(),run_started_at:new Date(offset+2000).toISOString(),updated_at:new Date(offset+4000).toISOString()};
 const fixture=network({runData:adjusted,bytes:zip({...regular,completed_ms:offset+3000},8,'regular'),kind:'regular'});
 const read=async(url,options)=>{
  if(url.includes('/workflows/')&&url.includes('/runs?')){
   const status=new URL(url).searchParams.get('status');
   return Response.json(status?{total_count:0,workflow_runs:[]}:{total_count:1,workflow_runs:[adjusted]});
  }
  return fixture(url,options);
 };
 const result=await inspectImportExecution(read,{token:'fixture',now:offset+5000});
 assert.equal(result.execution_verified,true);assert.equal(result.import_current,null);assert.equal(result.evidence_trusted,false);assert.equal(result.dispatch,false);
});

import {inspectPendingAttempt} from './dispatch-reconciliation.mjs';
test('pending attempt discovery advances durably and never retries on absence',async()=>{
 const db=new DatabaseSync(':memory:');
 const sql={exec(q,...args){const s=db.prepare(q);return /^SELECT/i.test(q)?s.all(...args):(s.run(...args),[]);}};
 const storage={sql,transactionSync(fn){db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
 initDispatchLedger(sql);
 sql.exec('INSERT INTO dispatch_attempts VALUES (?, ?, ?)','123',1000,'uncertain');
 const args={token:'fixture',actorId:'999',now:5000};
 const scan=rows=>async()=>Response.json({total_count:rows.length,workflow_runs:rows});
 assert.equal((await inspectPendingAttempt(storage,scan([]),args)).reason,'absence_not_proof');
 assert.equal((await inspectPendingAttempt(storage,scan([{...run,status:'queued'}]),args)).reason,'run_queued');
 assert.equal(sql.exec('SELECT outcome FROM dispatch_attempts')[0].outcome,'run_queued');
 assert.equal((await inspectPendingAttempt(storage,scan([{...run,status:'in_progress'}]),args)).reason,'run_in_progress');
 const fixture=network();
 const result=await inspectPendingAttempt(storage,async(url,options)=>url.includes('/workflows/')?Response.json({total_count:1,workflow_runs:[run]}):fixture(url,options),args);
 assert.equal(result.release,true);assert.equal(sql.exec('SELECT outcome FROM dispatch_attempts')[0].outcome,'completed_no_valid_reports');
 assert.equal((await inspectPendingAttempt(storage,scan([]),args)).reason,'no_open_attempt');
});

import {runControlledTick,CONTROLLED_POLICY_VERSION,PREGAME_POLICY_VERSION} from './controlled-tick.mjs';
for(const policy of [CONTROLLED_POLICY_VERSION,PREGAME_POLICY_VERSION]){
test('integrated controlled tick reserves exactly one attempt with '+policy,async()=>{
 const db=new DatabaseSync(':memory:');
 const sql={exec(q,...args){const s=db.prepare(q);return /^SELECT/i.test(q)?s.all(...args):(s.run(...args),[]);}};
 const storage={sql,transactionSync(fn){db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
 initDispatchLedger(sql);
 const now=90000000,created=now-7200000;
 const env={MODE:'controlled_failover',CORE43_FAILOVER_ENABLED:'yes',CORE43_FAILOVER_POLICY:policy,CORE43_PREGAME_ENABLED:'yes',GITHUB_HISTORY_TOKEN:'read-fixture',GITHUB_DISPATCH_TOKEN:'write-fixture',CORE43_DISPATCH_ACTOR_ID:'999',CORE43_OBSERVER_TOKEN:'fixture-only-token-that-is-long-enough-for-tests'};
 const regular={...record,attempt_id:null,event:'schedule',completed_ms:created+3000};
 const runData={...run,event:'schedule',display_title:'CORE43 starter feed',created_at:new Date(created).toISOString(),run_started_at:new Date(created+2000).toISOString(),updated_at:new Date(created+4000).toISOString()};
 const fixture=network({runData,bytes:zip(regular,8,'regular'),kind:'regular'});
 let dispatches=0;
 const fetcher=async(url,options)=>{
  if(url.includes('api-web.nhle.com'))return Response.json({currentDate:'1970-01-01',games:[{id:123,gameDate:'1970-01-01',startTimeUTC:new Date(now+3600000).toISOString(),gameState:'FUT',gameScheduleState:'OK'}]});
  if(url.endsWith('/dispatches')){dispatches++;assert.equal(options.method,'POST');assert.equal(options.headers.Authorization,'Bearer write-fixture');assert.equal(JSON.parse(options.body).inputs.failover_attempt_id,String(now));return new Response(null,{status:204});}
  if(url.includes('/functions/v1/'))return Response.json({version:1,checked_ms:now,latest_snapshot:new Date(policy===PREGAME_POLICY_VERSION?now-60000:created).toISOString(),latest_source_snapshot:new Date(policy===PREGAME_POLICY_VERSION?now-60000:created).toISOString(),snapshot_count:4,import_current:null,evidence_trusted:false});
  if(url.includes('/workflows/')&&url.includes('/runs?'))return Response.json(new URL(url).searchParams.has('status')?{total_count:0,workflow_runs:[]}:{total_count:1,workflow_runs:[runData]});
  return fixture(url,options);
 };
 assert.equal((await runControlledTick(storage,{...env,CORE43_FAILOVER_ENABLED:'no'},()=>assert.fail('network'),now,()=>now)).reason,'disabled');
 const results=await Promise.all([runControlledTick(storage,env,fetcher,now,()=>now+3000),runControlledTick(storage,env,fetcher,now+2000,()=>now+3000)]);
 assert.equal(dispatches,1);assert.equal(results.filter(r=>r.reason==='accepted').length,1);
 assert.equal(sql.exec('SELECT outcome FROM dispatch_attempts')[0].outcome,'accepted');
 assert.equal((await runControlledTick(storage,env,()=>assert.fail('network'),now+2000,()=>now+300001)).reason,'invalid_slot');
 const again=await runControlledTick(storage,env,fetcher,now+2000,()=>now+3000);
 assert.equal(again.dispatch,false);assert.equal(dispatches,1);
});
}
