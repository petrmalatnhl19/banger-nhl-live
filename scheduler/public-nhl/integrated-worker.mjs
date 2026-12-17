// Separate public data scheduler candidate. Disabled by default; no public endpoint.
import shadow,{API,createReader,observe,shadowTick,observationReason} from './worker.mjs';
import {JOBS} from './policy.mjs';
import {DispatchLedger} from './dispatch-ledger.mjs';
import {controlledTick} from './controlled-tick.mjs';
import {dispatchRequest} from './dispatch-pilot.mjs';
import {observeLineupFreshness} from './lineup-freshness.mjs';
import {lineupRefreshTick} from './lineup-refresh.mjs';
import {planRotowireRefresh,rotowireRefreshTick,createRotowireSender} from './rotowire-refresh.mjs';

const internalURL='https://public-nhl-coordinator.invalid/tick';
const observationURL='https://public-nhl-coordinator.invalid/observe';
const lineupURL='https://public-nhl-coordinator.invalid/lineup-refresh';
const rotowireURL='https://public-nhl-coordinator.invalid/rotowire-refresh';
const unavailable=reason=>({status:'blocked',reason});
function authorization(env){
  return {mode:env.MODE,enabled:env.PUBLIC_NHL_DISPATCH_ENABLED==='yes',
    approved:env.PUBLIC_NHL_PILOT_POLICY==='public-nhl-pilot-v1',
    nativeSchedulesDisabled:env.PUBLIC_NHL_NATIVE_SCHEDULES_DISABLED==='yes',
    actorId:/^[1-9]\d*$/.test(env.GITHUB_DISPATCH_ACTOR_ID??'')?Number(env.GITHUB_DISPATCH_ACTOR_ID):null};
}
function authorized(env){
  const a=authorization(env);
  return a.mode==='controlled'&&a.enabled&&a.approved&&a.nativeSchedulesDisabled&&
    Number.isSafeInteger(a.actorId)&&a.actorId>0&&
    typeof env.GITHUB_DISPATCH_TOKEN==='string'&&env.GITHUB_DISPATCH_TOKEN.trim().length>0&&
    typeof env.GITHUB_READ_TOKEN==='string'&&env.GITHUB_READ_TOKEN.trim().length>0&&
    env.GITHUB_DISPATCH_TOKEN!==env.GITHUB_READ_TOKEN&&
    typeof env.GITHUB_PUBLIC_CHECKS_TOKEN==='string'&&env.GITHUB_PUBLIC_CHECKS_TOKEN.trim().length>0&&
    env.GITHUB_PUBLIC_CHECKS_TOKEN!==env.GITHUB_DISPATCH_TOKEN&&env.GITHUB_PUBLIC_CHECKS_TOKEN!==env.GITHUB_READ_TOKEN;
}
function lineupAuthorized(env){
  return env.LINEUP_FRESHNESS_MODE==='controlled'&&env.LINEUP_NATIVE_SCHEDULES_DISABLED==='yes'&&authorized(env);
}
function rotowireAuthorized(env){
  return env.ROTOWIRE_SCHEDULER_MODE==='controlled'&&env.ROTOWIRE_SCHEDULER_ENABLED==='yes'&&
    env.ROTOWIRE_SCHEDULER_POLICY==='rotowire-recovery-v1'&&authorized(env);
}
function tickValid(time,now){
  return Number.isFinite(time)&&Number.isFinite(now)&&time<=now+120_000&&now-time<=600_000;
}
export function createSender(token,fetcher=(...args)=>globalThis.fetch(...args)){
  if(typeof token!=='string'||!token.trim())throw new Error('missing_dispatch_token');
  return async request=>{
    // Rebuild and compare the entire allowlisted request; no arbitrary URLs or inputs.
    const action=Object.keys(JOBS).find(k=>dispatchRequest(k).url===request?.url);
    if(!action)throw new Error('unapproved_dispatch');
    const exact=dispatchRequest(action);
    if(request.method!==exact.method||request.apiVersion!==exact.apiVersion||
       JSON.stringify(request.body)!==JSON.stringify(exact.body))throw new Error('unapproved_dispatch');
    return fetcher(exact.url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(10_000),
      headers:{'Authorization':'Bearer '+token,'Accept':'application/vnd.github+json',
        'Content-Type':'application/json','X-GitHub-Api-Version':exact.apiVersion,
        'User-Agent':'banger-public-nhl-scheduler'},body:JSON.stringify(exact.body)});
  };
}
function project(o){
  return {complete:o.complete,main:o.main,active:o.active,snapshots:o.snapshots,
    latest:Object.fromEntries(Object.entries(o.latest).map(([k,v])=>[k,v?{id:v.id,status:v.status,created_at:v.created_at}:null])),
    prs:o.prs.map(p=>({number:p.number,state:p.state,draft:p.draft,title:p.title,mergeable:p.mergeable,
      head:{ref:p.head?.ref,sha:p.head?.sha,repo:{full_name:p.head?.repo?.full_name}},
      base:{ref:p.base?.ref,sha:p.base?.sha}})),
    candidates:o.candidates?.map(e=>({number:e.number,head:e.head,timestamp:e.timestamp,
      comparison:e.comparison?{status:e.comparison.status,behind_by:e.comparison.behind_by}:null,
      checks:e.checks?.map(c=>({name:c.name,status:c.status,conclusion:c.conclusion,app:{slug:c.app?.slug}}))}))};
}
export async function integratedTick(env,scheduledTime,{clock=Date.now,log=console.log}={}){
  if(env.MODE==='disabled')return {action:null,reason:'disabled'};
  const shadowMode=env.MODE==='shadow';
  if(!shadowMode&&!authorized(env))return unavailable('authorization_required');
  if(!tickValid(scheduledTime,clock())){
    if(shadowMode)throw new Error('invalid_or_delayed_tick');
    return unavailable('invalid_or_delayed_tick');
  }
  if(!env.PUBLIC_NHL_COORDINATOR)return unavailable('missing_coordinator');
  const stub=env.PUBLIC_NHL_COORDINATOR.get(env.PUBLIC_NHL_COORDINATOR.idFromName('public-nhl-v1'));
  const headers={'Content-Type':'application/json'};
  const observation=await stub.fetch(observationURL,{method:'POST',headers,body:JSON.stringify({scheduledTime})});
  if(!observation.ok)throw new Error(safeRuntimeReason(new Error((await observation.json()).reason)));
  if(shadowMode){
    const {plan,record}=await observation.json();
    log(record);
    return plan;
  }
  // Two fresh GitHub reads remain in separate invocations. Forward only
  // the projected evidence so the cron does not parse GitHub responses.
  const response=await stub.fetch(internalURL,{method:'POST',headers,body:await observation.text()});
  if(!response.ok)throw new Error('coordinator_failed');
  const result=await response.json();
  log(JSON.stringify({kind:'PUBLIC_NHL_CONTROLLED_TICK',checkedAt:new Date(clock()).toISOString(),result}));
  return result;
}
export class PublicNHLCoordinator {
  constructor(ctx,env){this.env=env;this.storage=ctx.storage;this.busy=false;}
  async fetch(request){
    if(request.url===lineupURL&&request.method==='POST')return this.refreshLineups(request);
    if(request.url===rotowireURL&&request.method==='POST')return this.refreshRotowire(request);
    if(request.url===observationURL&&request.method==='POST')return this.readObservation(request);
    if(request.url!==internalURL||request.method!=='POST')return new Response('Not found',{status:404});
    if(!authorized(this.env))return Response.json(unavailable('authorization_required'));
    if(this.busy)return Response.json(unavailable('coordinator_busy'));
    this.busy=true;
    try{
      const payload=await request.json();
      if(!tickValid(payload?.scheduledTime,Date.now()))return Response.json(unavailable('invalid_or_delayed_tick'));
      const read=createReader(this.env.GITHUB_READ_TOKEN,undefined,this.env.GITHUB_PUBLIC_CHECKS_TOKEN);
      this.ledger??=new DispatchLedger(this.storage);
      const result=await controlledTick({authorization:authorization(this.env),ledger:this.ledger,
        firstObservation:payload.firstObservation,firstObservedAt:payload.firstObservedAt,
        observe:()=>observe(read,{dispatchHistoryOnly:true}),
        readRun:id=>{if(!Number.isSafeInteger(id)||id<=0)throw new Error('invalid_run_id');return read('/actions/runs/'+id);},
        send:createSender(this.env.GITHUB_DISPATCH_TOKEN)});
      return Response.json(result);
    }catch{
      // Do not leak credentials, remote response bodies or reservation details.
      console.error(JSON.stringify({kind:'PUBLIC_NHL_COORDINATOR_ERROR'}));
      return Response.json({status:'uncertain',reason:'coordinator_error'},{status:503});
    }finally{this.busy=false;}
  }
  async refreshLineups(request){
    if(!lineupAuthorized(this.env))return Response.json(unavailable('lineup_authorization_required'));
    if(this.busy)return Response.json(unavailable('lineup_coordinator_busy'));
    this.busy=true;
    try{
      const {scheduledTime,observation}=await request.json();
      if(!tickValid(scheduledTime,Date.now()))return Response.json(unavailable('invalid_or_delayed_tick'));
      const read=createReader(this.env.GITHUB_READ_TOKEN,undefined,this.env.GITHUB_PUBLIC_CHECKS_TOKEN);
      const send=({path,body})=>fetch(API+path,{
        method:'POST',redirect:'manual',signal:AbortSignal.timeout(10_000),
        headers:{Authorization:'Bearer '+this.env.GITHUB_DISPATCH_TOKEN,Accept:'application/vnd.github+json',
          'Content-Type':'application/json','X-GitHub-Api-Version':'2026-03-10','User-Agent':'banger-public-nhl-scheduler'},
        body:JSON.stringify(body),
      });
      return Response.json(await lineupRefreshTick({observation,read,send,storage:this.storage,
        actorId:authorization(this.env).actorId}));
    }catch(error){
      return Response.json(unavailable(observationReason(error)??'lineup_coordinator_error'));
    }finally{this.busy=false;}
  }
  async refreshRotowire(request){
    const shadowMode=this.env.MODE!=='disabled'&&this.env.ROTOWIRE_SCHEDULER_MODE==='shadow';
    if(!shadowMode&&!rotowireAuthorized(this.env))return Response.json(unavailable('rotowire_authorization_required'));
    if(this.busy)return Response.json(unavailable('rotowire_coordinator_busy'));
    this.busy=true;
    try{
      const {scheduledTime}=await request.json();
      const now=Date.now();
      if(!Number.isSafeInteger(scheduledTime)||scheduledTime>now||now-scheduledTime>300_000)
        return Response.json(unavailable('invalid_or_delayed_tick'));
      const read=createReader(this.env.GITHUB_READ_TOKEN);
      if(shadowMode)return Response.json(await planRotowireRefresh(read,now));
      return Response.json(await rotowireRefreshTick({read,
        send:createRotowireSender(this.env.GITHUB_DISPATCH_TOKEN),storage:this.storage,
        actorId:authorization(this.env).actorId,scheduledTime}));
    }catch{
      return Response.json(unavailable('rotowire_coordinator_error'));
    }finally{this.busy=false;}
  }
  async readObservation(request){
    const shadowMode=this.env.MODE==='shadow';
    if(!shadowMode&&!authorized(this.env))
      return Response.json(unavailable('authorization_required'),{status:403});
    try{
      const {scheduledTime}=await request.json();
      if(!tickValid(scheduledTime,Date.now()))throw new Error('invalid_or_delayed_tick');
      if(shadowMode){
        let record;
        const plan=await shadowTick(this.env,scheduledTime,{log:line=>{record=line;}});
        return Response.json({plan,record});
      }
      const read=createReader(this.env.GITHUB_READ_TOKEN,undefined,this.env.GITHUB_PUBLIC_CHECKS_TOKEN);
      const firstObservation=project(await observe(read,{dispatchHistoryOnly:true}));
      return Response.json({scheduledTime,firstObservation,firstObservedAt:Date.now()});
    }catch(error){
      return Response.json({reason:safeRuntimeReason(error)},{status:503});
    }
  }
}
function safeRuntimeReason(error){
  const reason=observationReason(error);if(reason)return reason;
  const message=error?.message;
  if(typeof message==='string'&&/^(github_http_\d{3}|missing_read_token|invalid_github_response|invalid_or_delayed_tick|unsupported_mode|coordinator_failed|authorization_required|runtime_unclassified|runtime_illegal_invocation|runtime_timeout_api)$/.test(message))return message;
  if(typeof message==='string'&&/illegal invocation/i.test(message))return 'runtime_illegal_invocation';
  if(typeof message==='string'&&/AbortSignal\.timeout/.test(message))return 'runtime_timeout_api';
  return 'runtime_unclassified';
}
export default {fetch:shadow.fetch,scheduled(event,env,ctx){
  if(env.MODE!=='disabled'&&['shadow','controlled'].includes(env.ROTOWIRE_SCHEDULER_MODE)&&
     Number.isSafeInteger(event.scheduledTime)&&event.scheduledTime<=Date.now()&&Date.now()-event.scheduledTime<=300_000){
    ctx.waitUntil((async()=>{
      if(!env.PUBLIC_NHL_COORDINATOR)throw new Error('missing_coordinator');
      const stub=env.PUBLIC_NHL_COORDINATOR.get(env.PUBLIC_NHL_COORDINATOR.idFromName('rotowire-refresh-v1'));
      const response=await stub.fetch(rotowireURL,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({scheduledTime:event.scheduledTime})});
      if(!response.ok)throw new Error('rotowire_coordinator_failed');
      console.log(JSON.stringify({kind:'ROTOWIRE_SCHEDULER_TICK',mode:env.ROTOWIRE_SCHEDULER_MODE,
        scheduledAt:new Date(event.scheduledTime).toISOString(),checkedAt:new Date().toISOString(),result:await response.json()}));
    })().catch(()=>console.error(JSON.stringify({kind:'ROTOWIRE_SCHEDULER_ERROR'}))));
  }
  if(env.MODE!=='disabled'&&['shadow','controlled'].includes(env.LINEUP_FRESHNESS_MODE)&&tickValid(event.scheduledTime,Date.now())){
    ctx.waitUntil(observeLineupFreshness(event.scheduledTime).then(async observation=>{
      console.log(JSON.stringify(observation));
      if(!lineupAuthorized(env))return;
      if(!env.PUBLIC_NHL_COORDINATOR)throw new Error('missing_coordinator');
      const stub=env.PUBLIC_NHL_COORDINATOR.get(env.PUBLIC_NHL_COORDINATOR.idFromName('lineup-refresh-v1'));
      const response=await stub.fetch(lineupURL,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({scheduledTime:event.scheduledTime,observation})});
      if(!response.ok)throw new Error('lineup_coordinator_failed');
      console.log(JSON.stringify({kind:'LINEUP_REFRESH_CONTROLLED_TICK',checkedAt:new Date().toISOString(),
        result:await response.json()}));
    }).catch(()=>{
      console.error(JSON.stringify({kind:'LINEUP_FRESHNESS_SHADOW_ERROR'}));
    }));
  }
  ctx.waitUntil(integratedTick(env,event.scheduledTime).catch(error=>{
    console.error(JSON.stringify({kind:'PUBLIC_NHL_TICK_ERROR',reason:safeRuntimeReason(error)}));
    throw new Error('public_nhl_tick_failed');
  }));
}};
