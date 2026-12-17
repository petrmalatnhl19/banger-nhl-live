// Independent, bounded recovery of the existing RotoWire observation import.
// GitHub run success is execution evidence, not proof of fresh source data.
import {ACTIVE, REPO} from './policy.mjs';

export const WORKFLOW = 'core43-rotowire-observations.yml';
export const INTERVAL_MS = 20 * 60_000;
const SLOT_MS = 5 * 60_000;
const KEY = 'rotowire-refresh-v1';
const HISTORY = '/actions/workflows/' + WORKFLOW + '/runs?branch=main&per_page=';
const API = 'https://api.github.com/repos/' + REPO;
const TERMINAL = new Set(['success','failure','cancelled','timed_out','action_required','neutral','skipped','stale','startup_failure']);
const positive = x => Number.isSafeInteger(x) && x > 0;
const time = x => typeof x === 'string' && /(Z|[+-]\d\d:\d\d)$/.test(x) ? Date.parse(x) : NaN;
const result = (reason, extra={}) => ({reason, dispatch:false, sourceFreshnessVerified:false, ...extra});
const validAttempt = x => typeof x === 'string' && /^\d{10,16}$/.test(x) && positive(Number(x)) && Number(x)%SLOT_MS===0;
const title = attempt => 'RotoWire scheduler ' + attempt;

function listValid(payload,limit){
  return Number.isSafeInteger(payload?.total_count) && payload.total_count>=0 &&
    Array.isArray(payload.workflow_runs) && payload.workflow_runs.length===Math.min(limit,payload.total_count);
}
function knownRun(run,now){
  const created=time(run?.created_at),updated=time(run?.updated_at);
  return positive(run?.id) && run.repository?.full_name===REPO &&
    run.head_repository?.full_name===REPO && run.head_branch==='main' &&
    ['', '@main', '@refs/heads/main'].some(s=>run.path==='.github/workflows/'+WORKFLOW+s) &&
    ['schedule','workflow_dispatch'].includes(run.event) &&
    Number.isFinite(created) && created<=updated && updated<=now &&
    (ACTIVE.includes(run.status) || (run.status==='completed' && TERMINAL.has(run.conclusion)));
}
function correlated(run,pending,actorId,now){
  return knownRun(run,now) && run.event==='workflow_dispatch' &&
    run.actor?.id===actorId && run.triggering_actor?.id===actorId &&
    run.run_attempt===1 && run.display_title===title(pending.attemptId) &&
    time(run.created_at)>=pending.requestedAt-60_000;
}
export async function planRotowireRefresh(read, now){
  if(!positive(now))return result('invalid_clock');
  try{
    const history=await read(HISTORY+'1');
    if(!listValid(history,1) || !history.workflow_runs.length)return result('history_unknown');
    const latest=history.workflow_runs[0];
    if(!knownRun(latest,now))return result('history_unknown');
    if(latest.status!=='completed')return result('workflow_active',{runId:latest.id});
    // A recent completion (even failure) limits retry storms. Do not equate
    // workflow success with source freshness or a database commit.
    if(now-time(latest.updated_at)<INTERVAL_MS)return result('recent_execution',{runId:latest.id});
    const activity=await Promise.all(ACTIVE.map(status=>read(HISTORY+'1&status='+status)));
    if(activity.some(x=>!listValid(x,1)))return result('activity_unknown');
    if(activity.some(x=>x.total_count>0))return result('workflow_active');
    return result('execution_overdue',{due:true,runId:latest.id,executionAgeSeconds:Math.floor((now-time(latest.updated_at))/1000)});
  }catch{return result('history_unavailable');}
}
export function createRotowireSender(token,fetcher=(...args)=>globalThis.fetch(...args)){
  if(typeof token!=='string'||!token.trim())throw new Error('missing_dispatch_token');
  return async attemptId=>{
    if(!validAttempt(attemptId))throw new Error('invalid_attempt_id');
    return fetcher(API+'/actions/workflows/'+WORKFLOW+'/dispatches',{
      method:'POST',redirect:'manual',signal:AbortSignal.timeout(10_000),
      headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json',
        'Content-Type':'application/json','X-GitHub-Api-Version':'2026-03-10','User-Agent':'banger-public-nhl-scheduler'},
      body:JSON.stringify({ref:'main',inputs:{scheduler_attempt_id:attemptId}})
    });
  };
}
async function reconcile(read,pending,actorId,now){
  try{
    let run;
    if(positive(pending.runId)){
      run=await read('/actions/runs/'+pending.runId);
      if(run?.id!==pending.runId || !correlated(run,pending,actorId,now))return {reason:'dispatch_identity_unknown'};
    }else{
      const history=await read(HISTORY+'30');
      if(!listValid(history,30))return {reason:'dispatch_identity_unknown'};
      const matches=history.workflow_runs.filter(x=>x?.display_title===title(pending.attemptId));
      if(matches.length!==1||!correlated(matches[0],pending,actorId,now))return {reason:'dispatch_unconfirmed'};
      run=matches[0];
    }
    return {reason:run.status==='completed'?'dispatch_completed':'dispatch_running',runId:run.id,
      completed:run.status==='completed',conclusion:run.conclusion};
  }catch{return {reason:'dispatch_history_unavailable'};}
}
export async function rotowireRefreshTick({read,send,storage,actorId,scheduledTime,clock=Date.now}){
  const now=clock();
  if(!positive(now)||!positive(scheduledTime)||scheduledTime>now||now-scheduledTime>SLOT_MS||!positive(actorId))
    return result('invalid_tick');
  const attemptId=String(Math.floor(scheduledTime/SLOT_MS)*SLOT_MS);
  if(!validAttempt(attemptId))return result('invalid_tick');
  const state=await storage.get(KEY)??{pending:null,lastAttemptAt:null};
  // Unknown durable state must not authorize dispatch.
  if(!Object.hasOwn(state,'pending') || !Object.hasOwn(state,'lastAttemptAt') ||
    !(state.lastAttemptAt===null || positive(state.lastAttemptAt)&&state.lastAttemptAt<=now))
    return result('ledger_invalid');
  if(state.pending!==null){
    const p=state.pending;
    if(!p||!validAttempt(p.attemptId)||!positive(p.requestedAt)||p.requestedAt>now||
       !(p.runId===null||positive(p.runId)))return result('ledger_invalid');
    const status=await reconcile(read,p,actorId,now);
    if(status.completed){
      await storage.put(KEY,{...state,pending:null});
    }else if(positive(status.runId)&&p.runId===null){
      await storage.put(KEY,{...state,pending:{...p,runId:status.runId}});
    }
    // Never dispatch again on the same reconciliation tick.
    return result(status.reason,{runId:status.runId??null,conclusion:status.conclusion??null});
  }
  if(state.lastAttemptAt!==null&&now-state.lastAttemptAt<INTERVAL_MS)return result('dispatch_cooldown');
  const plan=await planRotowireRefresh(read,now);
  if(plan.due!==true)return plan;
  const requestedAt=clock();
  if(!positive(requestedAt)||requestedAt<now||requestedAt-now>60_000||
     requestedAt-scheduledTime>SLOT_MS)return result('expired_plan');
  const pending={attemptId,requestedAt,runId:null};
  // Persist before making the one fixed GitHub request. Unknown outcome
  // is reconciled on later ticks, never blindly retried.
  await storage.put(KEY,{pending,lastAttemptAt:requestedAt});
  try{
    const response=await send(attemptId);
    if(response.status===200){
      const receipt=await response.json();
      if(positive(receipt?.workflow_run_id)){
        pending.runId=receipt.workflow_run_id;
        await storage.put(KEY,{pending,lastAttemptAt:requestedAt});
        return result('dispatch_acknowledged',{dispatch:true,runId:pending.runId});
      }
    }
    return result('dispatch_unconfirmed',{dispatch:null});
  }catch{return result('dispatch_unconfirmed',{dispatch:null});}
}
