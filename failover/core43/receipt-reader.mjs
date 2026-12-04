import {decodeReceiptZip,boundedBytes,MAX_ZIP_BYTES} from './receipt-zip.mjs';
import {validateImportReceipt} from './import-receipt.mjs';
const base='https://api.github.com/repos/petrmalatnhl19/banger-nhl-live/actions/runs/';
export async function findReceiptArtifact(fetcher,{token,runId,runAttempt,kind='dispatch'}={}){
 const fail=reason=>({ok:false,reason});
 if(!['dispatch','regular'].includes(kind)||typeof token!=='string'||!token.trim()||![runId,runAttempt].every(v=>typeof v==='string'&&/^\d{1,20}$/.test(v)))return fail('invalid_context');
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),5000);
 try{
  const response=await fetcher(base+runId+'/artifacts?per_page=100',{method:'GET',redirect:'manual',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'core43-receipt-reader'},signal:controller.signal});
  if(!response.ok)return fail('history_unavailable');
  const data=await response.json();
  if(!Array.isArray(data?.artifacts)||!Number.isSafeInteger(data.total_count)||data.total_count!==data.artifacts.length||data.total_count>100)return fail('incomplete_history');
  const matches=data.artifacts.filter(a=>a?.name==='core43-'+kind+'-receipt-'+runId+'-'+runAttempt);
  if(matches.length!==1)return fail('missing_or_ambiguous_receipt');
  const a=matches[0];
  if(a.expired!==false||!Number.isSafeInteger(a.id)||a.id<=0||String(a.workflow_run?.id)!==runId||typeof a.digest!=='string'||!/^sha256:[a-f0-9]{64}$/.test(a.digest))return fail('invalid_metadata');
  return {ok:true,artifact_id:String(a.id),digest:a.digest,verified:false};
 }catch{return fail('read_failed');}
 finally{clearTimeout(timer);}
}

const REPO='petrmalatnhl19/banger-nhl-live';
const API='https://api.github.com/repos/'+REPO+'/actions/';
const headers=token=>({Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'core43-receipt-reader','X-GitHub-Api-Version':'2022-11-28'});
const id=v=>typeof v==='string'&&/^[1-9][0-9]{0,19}$/.test(v);
export async function readVerifiedReceipt(fetcher,{token,attemptId,runId,runAttempt,actorId,startedMs,now=Date.now(),event='workflow_dispatch'}={}){
 const fail=reason=>({ok:false,reason});
 const regular=attemptId===null;
 const kind=regular?'regular':'dispatch';
 if(!token||![runId,runAttempt].every(id)||(!regular&&(!id(attemptId)||!id(actorId)||event!=='workflow_dispatch'))||!['schedule','push','workflow_dispatch'].includes(event)||!Number.isSafeInteger(startedMs)||!Number.isSafeInteger(now)||startedMs>now)return fail('invalid_context');
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),10000);
 const get=url=>fetcher(url,{method:'GET',redirect:'manual',headers:headers(token),signal:controller.signal});
 try{
  const response=await get(API+'runs/'+runId+'/attempts/'+runAttempt);
  if(!response.ok)return fail('run_unavailable');
  const r=await response.json();
  const created=Date.parse(r.created_at), started=Date.parse(r.run_started_at), updated=Date.parse(r.updated_at);
  if(String(r.id)!==runId||String(r.run_attempt)!==runAttempt||r.repository?.full_name!==REPO||r.head_repository?.full_name!==REPO||r.path!=='.github/workflows/core43-starter-feed.yml'||r.head_branch!=='main'||r.event!==event||(regular?r.display_title!=='CORE43 starter feed':(r.display_title!=='CORE43 failover '+attemptId||String(r.actor?.id)!==actorId||String(r.triggering_actor?.id)!==actorId))||r.status!=='completed'||r.conclusion!=='success'||![created,started,updated].every(Number.isFinite)||created<Math.floor(startedMs/1000)*1000||started<created||updated<started||updated>now)return fail('run_identity_or_status');
  const a=await findReceiptArtifact(fetcher,{token,runId,runAttempt,kind});
  if(!a.ok)return a;
  const redirect=await fetcher(API+'artifacts/'+a.artifact_id+'/zip',{method:'GET',redirect:'manual',headers:headers(token),signal:controller.signal});
  if(redirect.status!==302)return fail('download_unavailable');
  const url=new URL(redirect.headers.get('location')??'');
  // Only GitHub's HTTPS artifact storage; no credentials on second request.
  if(url.protocol!=='https:'||url.username||url.password||url.port||!(/^[a-z0-9-]+\.blob\.core\.windows\.net$/.test(url.hostname)||url.hostname==='objects.githubusercontent.com'))return fail('invalid_redirect');
  const download=await fetcher(url.href,{method:'GET',redirect:'manual',signal:controller.signal});
  if(!download.ok)return fail('download_unavailable');
  const bytes=await boundedBytes(download.body,MAX_ZIP_BYTES);
  const digest='sha256:'+Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(digest!==a.digest)return fail('digest_mismatch');
  const receipt=await decodeReceiptZip(bytes,kind);
  const result=validateImportReceipt(receipt,{attemptId,runId,runAttempt,startedMs:started,now:updated,event});
  if(result.receipt_valid!==true)return fail(result.reason);
  if(receipt.completed_ms<startedMs)return fail('pre_attempt_receipt');
  return {ok:true,receipt_valid:true,execution_completed:true,new_data_verified:false,receipt,artifact_id:a.artifact_id,digest};
 }catch{return fail('receipt_read_failed');}
 finally{clearTimeout(timer);}
}
