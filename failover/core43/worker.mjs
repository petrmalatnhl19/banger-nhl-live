// Scheduler with default-disabled controlled mode and separate shadow observation.
import {observeViaEndpoint} from './production-observation.mjs';
import {inspectImportExecution} from './import-execution-observation.mjs';
import {initDispatchLedger} from './dispatch-coordinator.mjs';
import {inspectPendingAttempt} from './dispatch-reconciliation.mjs';
import {assessReadiness} from './readiness-policy.mjs';
import {dispatchModeEnabled,runControlledTick} from './controlled-tick.mjs';
export const COOLDOWN = 30 * 60 * 1000;
export const WINDOW = 24 * 60 * 60 * 1000;
export const MAX_ATTEMPTS = 2;
export const SLOT = 15 * 60 * 1000;
export const HISTORY_FRESH_MS = 30 * 60 * 1000;

export function init(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY, created INTEGER NOT NULL, outcome TEXT NOT NULL)');
  sql.exec('CREATE TABLE IF NOT EXISTS shadow_ticks (scheduled INTEGER PRIMARY KEY, checked INTEGER NOT NULL, state TEXT NOT NULL)');
  sql.exec('CREATE TABLE IF NOT EXISTS shadow_diagnostics (slot INTEGER PRIMARY KEY, receipt TEXT NOT NULL)');
}

export function reserve(storage, event, now, enabled) {
  if (enabled !== true) return 'disabled';
  if (event.trusted !== true || event.complete !== true || event.active !== false || event.stale !== true) return 'blocked';
  if (typeof event.id !== 'string' || !/^[0-9]{1,20}$/.test(event.id)) return 'invalid_event';
  return storage.transactionSync(() => {
    const sql = storage.sql;
    const duplicate = [...sql.exec('SELECT id FROM attempts WHERE id = ?', event.id)];
    if (duplicate.length) return 'duplicate';
    const recent = [...sql.exec('SELECT created FROM attempts WHERE created > ? ORDER BY created DESC', now-WINDOW)];
    if (recent.length >= MAX_ATTEMPTS) return 'limit';
    if (recent.length && now-recent[0].created < COOLDOWN) return 'cooldown';
    sql.exec('INSERT INTO attempts VALUES (?, ?, ?)', event.id, now, 'reserved');
    return 'reserved';
  });
}

// Test adapter only: reservation persists even if the outcome is uncertain.
export async function simulate(storage, event, now, enabled, adapter) {
  const state = reserve(storage,event,now,enabled);
  if (state !== 'reserved') return state;
  try {
    await adapter(event.id);
    storage.sql.exec('UPDATE attempts SET outcome = ? WHERE id = ?', 'simulated_success',event.id);
    return 'simulated_success';
  } catch {
    storage.sql.exec('UPDATE attempts SET outcome = ? WHERE id = ?', 'uncertain',event.id);
    return 'uncertain';
  }
}

export class Ledger {
  constructor(ctx, env) { this.storage=ctx.storage; this.env=env; init(this.storage.sql); initDispatchLedger(this.storage.sql); }
  async fetch(request) {
    if(request.method==='POST' && new URL(request.url).pathname==='/controlled-tick'){
      if(this.env.MODE!=='controlled_failover')return Response.json({reason:'disabled',dispatch:false});
      try{
        const {scheduled_ms}=await request.json();
        return Response.json(await runControlledTick(this.storage,this.env,fetch,scheduled_ms));
      }catch{return Response.json({reason:'controlled_tick_unavailable',dispatch:false});}
    }
    if(request.method==='POST' && new URL(request.url).pathname==='/reconcile-shadow'){
      if(this.env.MODE!=='shadow'||this.env.CORE43_DEEP_OBSERVATION!=='yes')return Response.json({reason:'disabled',release:false,retry:false});
      try{return Response.json(await inspectPendingAttempt(this.storage,fetch,{token:this.env.GITHUB_HISTORY_TOKEN,actorId:this.env.CORE43_DISPATCH_ACTOR_ID}));}
      catch{return Response.json({reason:'reconciliation_unavailable',release:false,retry:false});}
    }
    if (request.method==='GET' && new URL(request.url).pathname==='/shadow-status') {
      const latest=await this.storage.get('latest-shadow');
      return Response.json({retry_not_before_ms:latest?.retry_not_before_ms ?? null});
    }
    if (request.method==='POST' && new URL(request.url).pathname==='/shadow') {
      const state=await request.json();
      if (!Number.isSafeInteger(state.scheduled_ms)||!Number.isSafeInteger(state.checked_ms)||state.dispatch!==false) return new Response('Invalid receipt',{status:400});
      const sql=this.storage.sql;
      const slot = Math.floor(state.scheduled_ms/SLOT)*SLOT;
      const inserted = this.storage.transactionSync(() => {
        const previous=[...sql.exec('SELECT receipt FROM shadow_diagnostics WHERE slot < ? ORDER BY slot DESC LIMIT 1',slot)][0];
        if(state.last_history_read_ms===null && previous) state.last_history_read_ms=JSON.parse(previous.receipt).last_history_read_ms ?? null;
        if ([...sql.exec('SELECT scheduled FROM shadow_ticks WHERE scheduled >= ? AND scheduled < ?',slot,slot+SLOT)].length) return false;
        sql.exec('INSERT INTO shadow_ticks VALUES (?, ?, ?)',state.scheduled_ms,state.checked_ms,state.state);
        sql.exec('INSERT INTO shadow_diagnostics VALUES (?, ?)',slot,JSON.stringify(state));
        sql.exec('DELETE FROM shadow_ticks WHERE scheduled < ?',state.checked_ms-8*WINDOW);
        sql.exec('DELETE FROM shadow_diagnostics WHERE slot < ?',state.checked_ms-8*WINDOW);
        return true;
      });
      if (inserted) {
        const latest=await this.storage.get('latest-shadow');
        if (!latest || latest.scheduled_ms<state.scheduled_ms) await this.storage.put('latest-shadow',state);
      }
      return Response.json({mode:'shadow',dispatch:false,duplicate:!inserted,last_history_read_ms:state.last_history_read_ms ?? null});
    }
    return Response.json({mode:'disabled', dispatch:false});
  }
}

const REPO='petrmalatnhl19/banger-nhl-live';
const URL_HISTORY='https://api.github.com/repos/'+REPO+'/actions/workflows/core43-starter-feed.yml/runs?branch=main&per_page=30';
const safeInt=(value)=>typeof value==='string' && /^\d{1,15}$/.test(value) ? Number(value) : null;
function metadata(response) {
  const get=(name)=>response.headers?.get(name) ?? null;
  return {http_status:response.status ?? null,rate_limit:safeInt(get('x-ratelimit-limit')),
    rate_remaining:safeInt(get('x-ratelimit-remaining')),rate_reset_epoch:safeInt(get('x-ratelimit-reset')),
    retry_after_seconds:safeInt(get('retry-after'))};
}
export async function inspectShadow(fetcher, now, options={}) {
  const started=Date.now();
  const base={mode:'shadow',dispatch:false,diagnostic_ok:false,history_available:false,
    http_status:null,rate_limit:null,rate_remaining:null,rate_reset_epoch:null,retry_after_seconds:null,
    run_count:null,history_age_seconds:null,history_age_ms:null,last_success_at:null,last_history_read_ms:null,source_age_seconds:null,source_age_basis:'not_measured_by_shadow'};
  let meta={};
  const finish=(state,reason,extra={})=>({...base,...meta,...extra,state,reason,duration_ms:Date.now()-started});
  const headers={Accept:'application/vnd.github+json','User-Agent':'core43-shadow-watchdog','X-GitHub-Api-Version':'2026-03-10'};
  if (typeof options.token==='string' && options.token.length) headers.Authorization='Bearer '+options.token;
  for(let attempt=1;attempt<=2;attempt++){
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),options.timeoutMs ?? 5000);
    let response, data, failure;
    try {
      response=await fetcher(URL_HISTORY,{method:'GET',headers,redirect:'manual',signal:controller.signal});
      meta={...metadata(response),attempt};
      if (!response.ok) {
        const status=response.status;
        failure=status===401?'http_401_authentication':status===403?(meta.rate_remaining===0||meta.retry_after_seconds!==null?'rate_limited':'http_403_forbidden_or_restricted'):status===404?'http_404_not_found':status===429?'rate_limited':status>=500&&status<=599?'http_5xx':status>=300&&status<400?'unexpected_redirect':'unexpected_http_status';
      } else {
        try {data=await response.json()} catch {failure=controller.signal.aborted?'timeout':'invalid_json'}
      }
    } catch { failure=controller.signal.aborted?'timeout':'network_error';meta={attempt}; }
    finally {clearTimeout(timeout)}
    if(failure){
      if(attempt===1 && ['network_error','timeout','http_5xx'].includes(failure) && meta.rate_remaining!==0 && meta.retry_after_seconds==null){
        await new Promise(resolve=>setTimeout(resolve,options.backoffMs ?? 250));continue;
      }
      const retryNotBefore=failure==='rate_limited'||meta.retry_after_seconds!=null ? Math.max(Date.now()+1000*(meta.retry_after_seconds ?? 60),meta.rate_remaining===0?(meta.rate_reset_epoch ?? 0)*1000:0) : null;
      return finish('history_unavailable',failure,{retry_not_before_ms:retryNotBefore});
    }
    if(!Array.isArray(data?.workflow_runs) || data.workflow_runs.some(r=>!r || typeof r!=='object' || typeof r.head_branch!=='string' || typeof r.head_repository?.full_name!=='string'))return finish('history_unavailable','unexpected_structure');
    const rows=data.workflow_runs.filter(r=>r?.head_branch==='main' && r.head_repository?.full_name===REPO);
    if(!rows.length)return finish('no_success','empty_history',{history_available:true,run_count:0,last_history_read_ms:Date.now()});
    if(rows.some(r=>typeof r.status!=='string'||!Number.isFinite(Date.parse(r.updated_at))||Date.parse(r.updated_at)>now))return finish('history_unavailable','unexpected_structure');
    const latestUpdate=Math.max(...rows.map(r=>Date.parse(r.updated_at)));
    const latest=rows.filter(r=>r.status==='completed' && r.conclusion==='success').map(r=>Date.parse(r.updated_at)).sort((a,b)=>b-a)[0];
    const active=rows.some(r=>r.status!=='completed');
    const ageMs=now-latestUpdate;
    const stale=ageMs>HISTORY_FRESH_MS;
    return finish(active?'active_or_queued':latest===undefined?'no_success':now-latest>HISTORY_FRESH_MS?'stale':'recent_success',
      stale?'stale_history':null,{history_available:true,diagnostic_ok:!stale,run_count:rows.length,last_history_read_ms:Date.now(),
      history_age_ms:ageMs,history_age_seconds:Math.floor(ageMs/1000),last_success_at:latest===undefined?null:new Date(latest).toISOString()});
  }
}
// Independent observations; null means not measured, never a successful check.
export function separateMetrics(report, scheduled, checked) {
  const valid=Number.isSafeInteger(scheduled)&&Number.isSafeInteger(checked);
  const age=report.history_age_ms;
  const success=Date.parse(report.last_success_at);
  return {
    metrics_schema:'core43.shadow.metrics.v2',
    slot_ms:valid?Math.floor(scheduled/SLOT)*SLOT:null,
    slot_delay_ms:valid?checked-Math.floor(scheduled/SLOT)*SLOT:null,
    scheduler_tick_observed:valid?true:null,
    github_history_read_ok:report.history_available===true?true:report.reason==='rate_limit_backoff'||report.reason==='ledger_error'?null:false,
    github_history_fresh:report.history_available===true&&Number.isSafeInteger(age)&&age>=0?age<=HISTORY_FRESH_MS:null,
    github_workflow_recent_success:report.history_available===true&&valid&&Number.isFinite(success)&&success<=checked?checked-success<=HISTORY_FRESH_MS:null,
    import_success:null,
    rotowire_source_age_seconds:null,
    rotowire_source_age_basis:'not_measured_by_shadow'
  };
}

export default {
  async fetch() { return new Response('Not found', {status:404}); },
  async scheduled(event, env) {
    if(env.MODE==='controlled_failover'){
      // Public fetch remains 404. Only cron invokes the internal Durable Object.
      if(!dispatchModeEnabled(env))return;
      const checked=Date.now();
      try{
        const ledger=env.LEDGER.get(env.LEDGER.idFromName('core43-isolated'));
        const r=await ledger.fetch('https://internal.invalid/controlled-tick',{method:'POST',body:JSON.stringify({scheduled_ms:event.scheduledTime})});
        if(!r.ok)throw Error('ledger_unavailable');
        console.log(JSON.stringify({kind:'core43_controlled_tick',scheduled_ms:event.scheduledTime,checked_ms:checked,duration_ms:Date.now()-checked,...await r.json()}));
      }catch{console.log(JSON.stringify({kind:'core43_controlled_tick',scheduled_ms:event.scheduledTime,checked_ms:checked,duration_ms:Date.now()-checked,reason:'ledger_unavailable'}));}
      return;
    }
    if (env.MODE !== 'shadow') return;
    const checked=Date.now();
    let report, ledger;
    try {
      ledger=env.LEDGER.get(env.LEDGER.idFromName('core43-isolated'));
      const status=await ledger.fetch('https://internal.invalid/shadow-status');
      if(!status.ok) throw Error('ledger_status_unavailable');
      const prior=await status.json();
      report=Number.isSafeInteger(prior.retry_not_before_ms)&&prior.retry_not_before_ms>checked
        ? {state:'history_unavailable',reason:'rate_limit_backoff',diagnostic_ok:false,history_available:false,retry_not_before_ms:prior.retry_not_before_ms,last_history_read_ms:null,dispatch:false}
        : await inspectShadow(fetch,checked,{token:env.GITHUB_HISTORY_TOKEN});
    } catch {
      console.log(JSON.stringify({kind:'core43_shadow_tick',...separateMetrics({reason:'ledger_error'},event.scheduledTime,checked),scheduled_ms:event.scheduledTime,checked_ms:checked,state:'history_unavailable',reason:'ledger_error',diagnostic_ok:false,storage_ok:false,dispatch:false}));
      return;
    }
    const source=await observeViaEndpoint(fetch,{token:env.CORE43_OBSERVER_TOKEN,now:Date.now()});
    let execution={execution_verified:false,reason:'not_enabled'},reconciliation={reason:'not_enabled'};
    if(env.CORE43_DEEP_OBSERVATION==='yes'&&report.history_available===true){
      execution=await inspectImportExecution(fetch,{token:env.GITHUB_HISTORY_TOKEN,now:Date.now()});
      try{
        const r=await ledger.fetch('https://internal.invalid/reconcile-shadow',{method:'POST'});
        if(r.ok)reconciliation=await r.json();
      }catch{reconciliation={reason:'reconciliation_unavailable'};}
    }
    const readiness=assessReadiness({source,execution,scheduledMs:event.scheduledTime,checkedMs:checked,now:Date.now()});
    const receipt={...report,...separateMetrics(report,event.scheduledTime,checked),
      readiness_reason:readiness.reason,
      would_dispatch:readiness.would_dispatch,
      execution_verified:execution.execution_verified===true,
      execution_reason:execution.reason,
      last_execution_ms:execution.last_execution_ms??null,
      active_run_observation:execution.active_or_queued??null,
      reconciliation_reason:reconciliation.reason,
      supabase_observation_ok:source.supabase_ok,
      supabase_observation_reason:source.reason,
      supabase_checked_ms:source.supabase_checked_ms??null,
      rotowire_source_age_seconds:source.supabase_ok?Math.floor(source.source_age_ms/1000):null,
      rotowire_source_age_basis:source.supabase_ok?'supabase_observation_view':'not_measured_by_shadow',
      rotowire_observation_age_seconds:source.supabase_ok?Math.floor(source.observation_age_ms/1000):null,
      import_success:null,evidence_trusted:false,
      scheduled_ms:event.scheduledTime,checked_ms:checked,dispatch:false};
    try {
      const saved=await ledger.fetch('https://internal.invalid/shadow',{method:'POST',body:JSON.stringify(receipt)});
      if(!saved.ok) throw Error('shadow_receipt_not_saved');
      const result=await saved.json();
      console.log(JSON.stringify({kind:'core43_shadow_tick',...receipt,last_history_read_ms:result.last_history_read_ms,duplicate:result.duplicate===true,storage_ok:true}));
    } catch {
      console.log(JSON.stringify({kind:'core43_shadow_tick',...receipt,diagnostic_ok:false,storage_ok:false,reason:'ledger_error'}));
    }
  }
};
