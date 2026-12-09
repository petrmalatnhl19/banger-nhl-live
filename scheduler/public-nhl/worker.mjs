// Read-only scheduled Worker. This module has no dispatch credential or POST path.
import {REPO,JOBS,IMPORTS,ACTIVE,validSHA,identifyPR,decide} from './policy.mjs';

export const API='https://api.github.com/repos/'+REPO;
const paths=Object.values(JOBS).map(j=>j.file);
const requireShape=(ok)=>{if(!ok)throw new Error('invalid_github_response');};
export function createReader(token,fetcher=(...args)=>globalThis.fetch(...args)) {
  if(typeof token!=='string'||!token.trim()) throw new Error('missing_read_token');
  return async function read(path,raw=false) {
    // All callers construct repository-local paths from fixed filenames and validated IDs.
    if(typeof path!=='string'||!path.startsWith('/')||path.startsWith('//')||path.includes('..')&&!path.startsWith('/compare/'))
      throw new Error('invalid_api_path');
    const response=await fetcher(API+path,{
      method:'GET', redirect:'manual', signal:AbortSignal.timeout(10_000),
      headers:{'Authorization':'Bearer '+token,'Accept':raw?'application/vnd.github.raw+json':'application/vnd.github+json',
        'X-GitHub-Api-Version':'2022-11-28','User-Agent':'banger-public-nhl-scheduler'}
    });
    if(!response.ok)throw new Error('github_http_'+response.status);
    return response.json();
  };
}
async function mainSHA(read) {
  const branch=await read('/branches/main');
  const sha=branch?.commit?.sha;
  requireShape(validSHA(sha));
  return sha;
}
function runsPath(file,status=null) {
  if(!paths.includes(file)||status!==null&&!ACTIVE.includes(status))throw new Error('invalid_workflow');
  return '/actions/workflows/'+file+'/runs?branch=main&per_page=1'+(status?'&status='+status:'');
}
function runList(result) {
  requireShape(Number.isSafeInteger(result?.total_count)&&result.total_count>=0&&Array.isArray(result.workflow_runs)
    && result.workflow_runs.length===Math.min(1,result.total_count));
  return result.workflow_runs;
}
async function snapshot(read,key,sha) {
  const j=JOBS[key];requireShape(validSHA(sha)&&IMPORTS.includes(key));
  const data=await read('/contents/'+j.path+'?ref='+sha,true);
  requireShape(data&&typeof data==='object'&&typeof data[j.field]==='string');
  return data[j.field];
}
export async function observe(read) {
  const main=await mainSHA(read);
  const active={},latest={},snapshots={};
  // Keep the number of simultaneous outgoing requests below Workers' connection limit.
  for(const key of Object.keys(JOBS)) {
    const file=JOBS[key].file;
    const history=runList(await read(runsPath(file)));
    latest[key]=history[0]??null;
    if(latest[key])requireShape(latest[key].head_branch==='main');
    const checks=await Promise.all(ACTIVE.map(status=>read(runsPath(file,status))));
    active[key]=checks.some(result=>runList(result).length>0);
    // Validate every response, even if an earlier response already showed an active run.
    checks.forEach(runList);
  }
  for(const key of IMPORTS)snapshots[key]=await snapshot(read,key,main);
  const open=await read('/pulls?state=open&base=main&per_page=100');
  requireShape(Array.isArray(open)&&open.length<100);
  const prs=open.filter(p=>IMPORTS.some(k=>p?.head?.ref===JOBS[k].branch));
  const obs={main,active,latest,snapshots,prs,complete:false};
  if(prs.length===1) {
    const key=identifyPR(prs[0]);
    if(key) {
      const pr=await read('/pulls/'+prs[0].number);
      requireShape(identifyPR(pr)===key&&pr.head.sha===prs[0].head.sha);
      obs.prs=[pr];
      // The workflow is the authoritative full payload and branch protection gate.
      obs.comparison=await read('/compare/'+main+'...'+pr.head.sha);
      const checks=await read('/commits/'+pr.head.sha+'/check-runs?per_page=100');
      requireShape(Array.isArray(checks?.check_runs)&&checks.total_count===checks.check_runs.length);
      obs.checks=checks.check_runs;
      obs.candidateTimestamp=await snapshot(read,key,pr.head.sha);
    }
  }
  requireShape(await mainSHA(read)===main);
  obs.complete=true;
  return obs;
}
export async function shadowTick(env,scheduledTime,{fetcher=(...args)=>globalThis.fetch(...args),now=Date.now(),log=console.log}={}) {
  if(env.MODE==='disabled')return {action:null,reason:'disabled'};
  if(env.MODE!=='shadow')throw new Error('unsupported_mode');
  if(!Number.isFinite(scheduledTime)||!Number.isFinite(now)||scheduledTime>now+120_000||now-scheduledTime>600_000)
    throw new Error('invalid_or_delayed_tick');
  const obs=await observe(createReader(env.GITHUB_READ_TOKEN,fetcher));
  const plan=decide(obs,now);
  log(JSON.stringify({kind:'PUBLIC_NHL_SCHEDULER_SHADOW',checkedAt:new Date(now).toISOString(),
    scheduledAt:new Date(scheduledTime).toISOString(),main:obs.main,active:obs.active,
    snapshots:obs.snapshots,latest:Object.fromEntries(Object.entries(obs.latest).map(([k,v])=>[k,v?{id:v.id,status:v.status,conclusion:v.conclusion,createdAt:v.created_at}:null])),
    openPRs:obs.prs.map(p=>p.number),plan,dispatched:false}));
  return plan;
}
export default {
  fetch(){return new Response('Not found',{status:404});},
  scheduled(event,env,ctx){
    ctx.waitUntil(shadowTick(env,event.scheduledTime).catch(error=>{
      // Never log a request, response body, header, or credential.
      const reason=/^(github_http_\d{3}|missing_read_token|invalid_github_response|invalid_or_delayed_tick|unsupported_mode)$/.test(error?.message)
        ? error.message:'observation_failed';
      console.error(JSON.stringify({kind:'PUBLIC_NHL_SCHEDULER_BLOCKED',reason,dispatched:false}));
      throw new Error(reason);
    }));
  }
};
