// Read-only scheduled Worker. This module has no dispatch credential or POST path.
import {REPO,JOBS,IMPORTS,ACTIVE,validSHA,identifyPR,decide} from './policy.mjs';

export const API='https://api.github.com/repos/'+REPO;
const paths=Object.values(JOBS).map(j=>j.file);
const requireShape=(ok,stage)=>{if(!ok)throw new Error('invalid_github_response:'+stage);};
const validRunList=result=>Number.isSafeInteger(result?.total_count)&&result.total_count>=0&&Array.isArray(result.workflow_runs)
    && result.workflow_runs.length===Math.min(1,result.total_count);
// Only fixed endpoint classes and a bounded interpretation of rate-limit headers
// are retained. Never log the request URL, response body or arbitrary headers.
function httpReason(path,response,publicChecks){
  const endpoint=publicChecks?'public_checks':
    path.startsWith('/branches/')?'branch':
    path.startsWith('/actions/')?'actions':
    path.startsWith('/contents/')?'contents':
    path.startsWith('/pulls')?'pulls':
    path.startsWith('/compare/')?'compare':'other';
  const get=name=>response.headers?.get?.(name)??null;
  const limited=response.status===403||response.status===429;
  const category=limited&&get('x-ratelimit-remaining')==='0'?'primary_rate_limit':
    limited&&/^[0-9]{1,10}$/.test(get('retry-after')??'')?'retry_after':
    response.status===429?'rate_limit_unspecified':
    response.status===403?'forbidden_unspecified':'http_error';
  return 'github_http_'+response.status+':'+endpoint+':'+category;
}
export function observationReason(error){
  const message=error?.message;
  return typeof message==='string'&&/^(invalid_github_response:(main_sha|main_changed|workflow_activity|workflow_history|history_branch|snapshot_identity|snapshot_payload|directory_shape|pull_list|pull_identity|check_list|json_decode)|github_http_\d{3}(?::(?:public_checks|branch|actions|contents|pulls|compare|other):(?:primary_rate_limit|retry_after|rate_limit_unspecified|forbidden_unspecified|http_error))?|missing_read_token|invalid_or_delayed_tick|unsupported_mode)$/.test(message)?message:null;
}
export function createReader(token,fetcher=(...args)=>globalThis.fetch(...args),checksToken) {
  if(typeof token!=='string'||!token.trim()) throw new Error('missing_read_token');
  return async function read(path,raw=false) {
    // All callers construct repository-local paths from fixed filenames and validated IDs.
    if(typeof path!=='string'||!path.startsWith('/')||path.startsWith('//')||path.includes('..')&&!path.startsWith('/compare/'))
      throw new Error('invalid_api_path');
    const publicChecks=/^\/commits\/[a-f0-9]{40}\/check-runs\?per_page=100$/.test(path);
    // Fine-grained personal tokens do not support Checks. This repository is public.
    // Use a separate public-read-only credential only for exact pinned CI checks.
    // During shadow migration, an absent credential preserves the old read path.
    // Never retry anonymously when an authenticated request fails.
    const credential=publicChecks?checksToken:token;
    const response=await fetcher(API+path,{
      method:'GET', redirect:'manual', signal:AbortSignal.timeout(10_000),
      headers:{...(typeof credential==='string'&&credential.trim()?{'Authorization':'Bearer '+credential}:{}),'Accept':raw?'application/vnd.github.raw+json':'application/vnd.github+json',
        'X-GitHub-Api-Version':'2022-11-28','User-Agent':'banger-public-nhl-scheduler'}
    });
    if(!response.ok)throw new Error(httpReason(path,response,publicChecks));
    try{return await response.json();}catch{throw new Error('invalid_github_response:json_decode');}
  };
}
async function mainSHA(read) {
  const branch=await read('/branches/main');
  const sha=branch?.commit?.sha;
  requireShape(validSHA(sha),'main_sha');
  return sha;
}
function runsPath(file,status=null) {
  if(!paths.includes(file)||status!==null&&!ACTIVE.includes(status))throw new Error('invalid_workflow');
  return '/actions/workflows/'+file+'/runs?branch=main&per_page=1'+(status?'&status='+status:'');
}
function runList(result,stage) {
  requireShape(validRunList(result),stage);
  return result.workflow_runs;
}
async function snapshot(read,key,sha) {
  const j=JOBS[key];requireShape(validSHA(sha)&&IMPORTS.includes(key),'snapshot_identity');
  const data=await read('/contents/'+j.path+'?ref='+sha,true);
  requireShape(data&&typeof data==='object'&&typeof data[j.field]==='string','snapshot_payload');
  return data[j.field];
}
export function metadataPath(path){return path.replace(/\.json$/,'-meta.json');}
function exactFile(entries,path){
  const found=entries.filter(item=>item?.path===path);
  return found.length===1&&found[0].type==='file'&&validSHA(found[0].sha)?found[0]:null;
}
function metadataTimestamp(record,path,blobSha){
  if(record&&typeof record==='object'&&Object.keys(record).length===4&&
     record.version===1&&record.path===path&&record.blobSha===blobSha&&
     typeof record.timestamp==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(record.timestamp)&&
     Number.isFinite(Date.parse(record.timestamp)))return record.timestamp;
  return null;
}
async function candidateMetadataTimestamp(comparison,path){
  const files=comparison?.files;
  if(!Array.isArray(files)||files.length>=300)return null;
  const findChanged=filename=>{
    const matches=files.filter(file=>file?.filename===filename);
    if(matches.length!==1)return null;
    const file=matches[0];
    return ['added','modified'].includes(file.status)&&validSHA(file.sha)?file:null;
  };
  const source=findChanged(path),metadata=findChanged(metadataPath(path));
  const patch=metadata?.patch;
  if(!source||typeof patch!=='string'||patch.length>1200)return null;
  // The collector emits one JSON line with a final newline. Verify the
  // reconstructed Git blob so a partial patch cannot establish freshness.
  const added=patch.split('\n').slice(1).filter(line=>line.startsWith('+'));
  if(added.length!==1)return null;
  const content=added[0].slice(1)+'\n';
  const encoder=new TextEncoder(),size=encoder.encode(content).length;
  if(size>512)return null;
  const data=encoder.encode('blob '+size+'\0'+content);
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-1',data));
  const sha=Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('');
  if(sha!==metadata.sha)return null;
  try{return metadataTimestamp(JSON.parse(content),path,source.sha);}
  catch{return null;}
}
export async function publishedSnapshots(read,sha){
  requireShape(validSHA(sha),'snapshot_identity');
  // GitHub directory entries give the actual immutable blob identities without
  // fetching file contents. A truncated or absent directory cannot prove a match.
  const entries=await read('/contents/data?ref='+sha);
  requireShape(Array.isArray(entries),'directory_shape');
  const usable=entries.length<1000;
  const snapshots={},sources={};
  for(const key of IMPORTS){
    const job=JOBS[key], metaPath=metadataPath(job.path);
    const source=usable?exactFile(entries,job.path):null;
    const meta=usable?exactFile(entries,metaPath):null;
    let value=null;
    if(source&&meta&&Number.isSafeInteger(meta.size)&&meta.size>0&&meta.size<=512){
      const record=await read('/contents/'+metaPath+'?ref='+sha,true);
      value=metadataTimestamp(record,job.path,source.sha);
    }
    // A missing, oversized or mismatched sidecar never establishes freshness.
    // Read the original pinned payload in those cases. API failures still abort.
    snapshots[key]=value??await snapshot(read,key,sha);
    sources[key]=value===null?'full':'metadata';
  }
  return {snapshots,sources};
}
export async function observe(read,{dispatchHistoryOnly=false}={}) {
  const main=await mainSHA(read);
  const active={},latest={};let snapshots={};
  // Probe all five active statuses repository-wide, with no age cutoff.
  // A verified zero result rules out activity for every target workflow.
  // Any nonzero result triggers the original exact per-workflow query.
  // Never infer absence from a truncated list or from the most recent run.
  for(const key of Object.keys(JOBS))active[key]=false;
  const probes=await Promise.all(ACTIVE.map(status=>
    read('/actions/runs?branch=main&per_page=1&status='+status)));
  const fallbackStatuses=[];
  for(let i=0;i<ACTIVE.length;i++){
    const valid=validRunList(probes[i]);
    if(valid&&probes[i].total_count===0)continue;
    if(!valid)fallbackStatuses.push(ACTIVE[i]);
    const keys=Object.keys(JOBS);
    const checks=await Promise.all(keys.map(key=>read(runsPath(JOBS[key].file,ACTIVE[i]))));
    checks.forEach(result=>runList(result,'workflow_activity'));
    for(let j=0;j<keys.length;j++)active[keys[j]] ||= checks[j].total_count>0;
  }
  // An active workflow blocks all dispatch. Do not fetch large snapshots or
  // PR/check bodies just to arrive at the same blocked decision.
  if(Object.values(active).some(Boolean)){
    requireShape(await mainSHA(read)===main,'main_changed');
    return {main,active,latest,snapshots,prs:[],complete:true,fallbackStatuses};
  }
  for(const key of Object.keys(JOBS)){
    // A schedule can still create an Actions run after its job is disabled.
    // Keep every event in the activity probes, but exclude these runs from
    // cooldown once the controlled-mode authorization has been checked.
    const path=runsPath(JOBS[key].file)+(dispatchHistoryOnly?'&event=workflow_dispatch':'');
    const history=runList(await read(path),'workflow_history');
    latest[key]=history[0]??null;
    if(latest[key]){
      requireShape(latest[key].head_branch==='main','history_branch');
      requireShape(!dispatchHistoryOnly||latest[key].event==='workflow_dispatch','workflow_history');
    }
  }
  const published=await publishedSnapshots(read,main);
  snapshots=published.snapshots;
  const open=await read('/pulls?state=open&base=main&per_page=100');
  requireShape(Array.isArray(open)&&open.length<100,'pull_list');
  const prs=open.filter(p=>IMPORTS.some(k=>p?.head?.ref===JOBS[k].branch));
  const obs={main,active,latest,snapshots,metadataSources:published.sources,fallbackStatuses,prs,complete:false};
  // At most one trusted PR per collector. Four bounded reads per candidate;
  // worst-case observation is 48 GETs including exact activity fallback.
  const keys=prs.map(identifyPR);
  obs.candidates=[];
  if(keys.every(Boolean)&&new Set(keys).size===keys.length&&
     new Set(prs.map(p=>p.number)).size===keys.length){
    for(let i=0;i<prs.length;i++){
      const listed=prs[i],key=keys[i];
      const pr=await read('/pulls/'+listed.number);
      requireShape(identifyPR(pr)===key&&pr.number===listed.number&&pr.head.sha===listed.head.sha,'pull_identity');
      obs.prs[i]=pr;
      const comparison=await read('/compare/'+main+'...'+pr.head.sha);
      const checks=await read('/commits/'+pr.head.sha+'/check-runs?per_page=100');
      requireShape(Array.isArray(checks?.check_runs)&&checks.total_count===checks.check_runs.length,'check_list');
      const metadata=await candidateMetadataTimestamp(comparison,JOBS[key].path);
      const timestamp=metadata??await snapshot(read,key,pr.head.sha);
      obs.candidates.push({number:pr.number,head:pr.head.sha,comparison,checks:checks.check_runs,
        timestamp,timestampSource:metadata===null?'full':'metadata'});
    }
  }
  requireShape(await mainSHA(read)===main,'main_changed');
  obs.complete=true;
  return obs;
}
export async function shadowTick(env,scheduledTime,{fetcher=(...args)=>globalThis.fetch(...args),now=Date.now(),log=console.log}={}) {
  if(env.MODE==='disabled')return {action:null,reason:'disabled'};
  if(env.MODE!=='shadow')throw new Error('unsupported_mode');
  if(!Number.isFinite(scheduledTime)||!Number.isFinite(now)||scheduledTime>now+120_000||now-scheduledTime>600_000)
    throw new Error('invalid_or_delayed_tick');
  const obs=await observe(createReader(env.GITHUB_READ_TOKEN,fetcher,env.GITHUB_PUBLIC_CHECKS_TOKEN));
  const plan=decide(obs,now);
  log(JSON.stringify({kind:'PUBLIC_NHL_SCHEDULER_SHADOW',checkedAt:new Date(now).toISOString(),
    scheduledAt:new Date(scheduledTime).toISOString(),main:obs.main,active:obs.active,
    snapshots:obs.snapshots,metadataSources:obs.metadataSources??{},fallbackStatuses:obs.fallbackStatuses??[],latest:Object.fromEntries(Object.entries(obs.latest).map(([k,v])=>[k,v?{id:v.id,status:v.status,conclusion:v.conclusion,createdAt:v.created_at}:null])),
    openPRs:obs.prs.map(p=>p.number),
    candidateTimestampSources:Object.fromEntries((obs.candidates??[]).map(c=>[c.number,c.timestampSource])),
    plan,dispatched:false}));
  return plan;
}
export default {
  fetch(){return new Response('Not found',{status:404});},
  scheduled(event,env,ctx){
    ctx.waitUntil(shadowTick(env,event.scheduledTime).catch(error=>{
      // Never log a request, response body, header, or credential.
      const reason=observationReason(error)??'observation_failed';
      console.error(JSON.stringify({kind:'PUBLIC_NHL_SCHEDULER_BLOCKED',reason,dispatched:false}));
      throw new Error(reason);
    }));
  }
};
