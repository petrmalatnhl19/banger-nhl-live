// Metadata discovery only. ZIP decoding and trusted receipt verification remain separate.
const base='https://api.github.com/repos/petrmalatnhl19/banger-nhl-live/actions/runs/';
export async function findReceiptArtifact(fetcher,{token,runId,runAttempt}={}){
 const fail=reason=>({ok:false,reason});
 if(typeof token!=='string'||!token.trim()||![runId,runAttempt].every(v=>typeof v==='string'&&/^\d{1,20}$/.test(v)))return fail('invalid_context');
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),5000);
 try{
  const response=await fetcher(base+runId+'/artifacts?per_page=100',{method:'GET',redirect:'error',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'core43-receipt-reader'},signal:controller.signal});
  if(!response.ok)return fail('history_unavailable');
  const data=await response.json();
  if(!Array.isArray(data?.artifacts)||!Number.isSafeInteger(data.total_count)||data.total_count!==data.artifacts.length||data.total_count>100)return fail('incomplete_history');
  const matches=data.artifacts.filter(a=>a?.name==='core43-dispatch-receipt-'+runId+'-'+runAttempt);
  if(matches.length!==1)return fail('missing_or_ambiguous_receipt');
  const a=matches[0];
  if(a.expired!==false||!Number.isSafeInteger(a.id)||a.id<=0||String(a.workflow_run?.id)!==runId||typeof a.digest!=='string'||!/^sha256:[a-f0-9]{64}$/.test(a.digest))return fail('invalid_metadata');
  return {ok:true,artifact_id:String(a.id),digest:a.digest,verified:false};
 }catch{return fail('read_failed');}
 finally{clearTimeout(timer);}
}
