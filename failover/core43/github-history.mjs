// Bounded read-only workflow history. Incomplete pages never authorize action.
const REPO='petrmalatnhl19/banger-nhl-live';
const API='https://api.github.com/repos/'+REPO+'/actions/workflows/core43-starter-feed.yml/runs';
export async function readStarterHistory(fetcher,{token,now=Date.now(),sinceMs=now-86400000,maxPages=10}={}){
 const fail=(reason,rateLimited=false)=>({history_complete:false,github_history_read_ok:false,github_rate_limited:rateLimited,active_or_queued:null,reason,runs:[]});
 if(typeof token!=='string'||!token.trim()||!Number.isSafeInteger(now)||!Number.isSafeInteger(sinceMs)||sinceMs<0||sinceMs>=now||!Number.isInteger(maxPages)||maxPages<1||maxPages>10)return fail('configuration');
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),10000);
 try{
  const rows=[];const ids=new Set();let total;
  for(let page=1;page<=maxPages;page++){
   const url=new URL(API);url.searchParams.set('branch','main');url.searchParams.set('created',new Date(sinceMs).toISOString()+'..'+new Date(now).toISOString());url.searchParams.set('per_page','100');url.searchParams.set('page',String(page));
   const response=await fetcher(url.href,{method:'GET',redirect:'manual',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'core43-history','X-GitHub-Api-Version':'2022-11-28'},signal:controller.signal});
   if(!response.ok)return fail('http_error',response.status===429||response.headers.get('x-ratelimit-remaining')==='0'||response.headers.has('retry-after'));
   const r=await response.json();
   if(!Array.isArray(r?.workflow_runs)||!Number.isSafeInteger(r.total_count)||r.total_count<0||r.total_count>maxPages*100||r.workflow_runs.length>100)return fail('incomplete_history');
   if(total!==undefined&&total!==r.total_count)return fail('history_changed');
   total=r.total_count;
   for(const run of r.workflow_runs){
    const t=Date.parse(run.created_at);
    if(!Number.isSafeInteger(run.id)||run.id<=0||ids.has(run.id)||run.head_branch!=='main'||run.head_repository?.full_name!==REPO||run.repository?.full_name!==REPO||run.path!=='.github/workflows/core43-starter-feed.yml'||typeof run.status!=='string'||typeof run.event!=='string'||!Number.isFinite(t)||t<Math.floor(sinceMs/1000)*1000||t>now)return fail('invalid_run');
    ids.add(run.id);rows.push(run);
   }
   if(rows.length===total)return {history_complete:true,github_history_read_ok:true,github_rate_limited:false,github_checked_ms:now,active_or_queued:rows.some(r=>r.status!=='completed'),runs:rows};
   if(r.workflow_runs.length!==100||rows.length>total)return fail('incomplete_history');
  }
  return fail('incomplete_history');
 }catch{return fail('read_failed');}
 finally{clearTimeout(timer);}
}

// Check all nonterminal statuses without a created-time filter. Read-only.
// Any incomplete status response is unknown, never evidence of an empty queue.
export async function inspectActiveStarterRuns(fetcher,{token,now=Date.now()}={}){
 const fail=reason=>({active_or_queued:null,history_complete:false,reason});
 if(typeof token!=='string'||!token.trim()||!Number.isSafeInteger(now))return fail('configuration');
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),15000);
 try{
  for(const status of ['queued','in_progress','requested','waiting','pending']){
   const url=new URL(API);url.searchParams.set('branch','main');url.searchParams.set('status',status);url.searchParams.set('per_page','100');
   const r=await fetcher(url.href,{method:'GET',redirect:'manual',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'core43-history','X-GitHub-Api-Version':'2022-11-28'},signal:controller.signal});
   if(!r.ok)return fail('status_unavailable');
   const data=await r.json();
   if(!Array.isArray(data?.workflow_runs)||!Number.isSafeInteger(data.total_count)||data.total_count<0||data.total_count!==data.workflow_runs.length)return fail('incomplete_status');
   if(data.workflow_runs.some(run=>run?.head_branch!=='main'||run.head_repository?.full_name!==REPO||run.repository?.full_name!==REPO||run.path!=='.github/workflows/core43-starter-feed.yml'||run.status!==status))return fail('invalid_status');
   if(data.total_count>0)return {active_or_queued:true,history_complete:true,reason:'active_run'};
  }
  return {active_or_queued:false,history_complete:true,reason:'no_active_runs',checked_ms:now};
 }catch{return fail('read_failed');}
 finally{clearTimeout(timer);}
}
