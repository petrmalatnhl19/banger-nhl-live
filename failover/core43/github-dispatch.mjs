// Transport only. Not wired to Worker; caller must persist reservation first.
const URL='https://api.github.com/repos/petrmalatnhl19/banger-nhl-live/actions/workflows/core43-starter-feed.yml/dispatches';
export async function dispatchStarter(fetcher,{enabled=false,token,reservation,timeoutMs=5000}={}){
 if(enabled!==true)return {state:'disabled'};
 if(typeof token!=='string'||!token.trim()||reservation?.state!=='reserved'||typeof reservation.id!=='string'||!/^\d{1,20}$/.test(reservation.id))return {state:'blocked'};
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),timeoutMs);
 try{
  const response=await fetcher(URL,{method:'POST',redirect:'manual',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json','User-Agent':'core43-dispatch','X-GitHub-Api-Version':'2022-11-28'},body:JSON.stringify({ref:'main',inputs:{failover_attempt_id:reservation.id}}),signal:controller.signal});
  if(response.status===204)return {state:'accepted',run_id:null};
  // Any non-204 requires reconciliation; never retry automatically.
  return {state:'uncertain',http_status:response.status};
 }catch{return {state:'uncertain'};}
 finally{clearTimeout(timer);}
}
