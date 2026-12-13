const NHL_SCORE = 'https://api-web.nhle.com/v1/score/';
const MINUTE = 60_000;
// Allow lead time for GitHub queueing, collection and the downstream dry-run.
const OPEN = 105 * MINUTE;
const CLOSE = 50 * MINUTE;
const eastern = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
});

export async function inspectPregameSchedule(fetcher, now) {
  const dates = new Set([eastern.format(now), eastern.format(now + OPEN)]);
  const games = new Map();
  try {
    for (const date of dates) {
      const response = await fetcher(NHL_SCORE + date, {
        redirect: 'error', signal: AbortSignal.timeout(6000),
        headers: {Accept: 'application/json'},
      });
      if (!response.ok) return null;
      const data = await response.json();
      if (data.currentDate !== date || !Array.isArray(data.games) || data.games.length > 32) return null;
      for (const game of data.games) {
        const kickoff = Date.parse(game?.startTimeUTC);
        if (!Number.isSafeInteger(game?.id) || game.id <= 0 || game.gameDate !== date ||
            !Number.isFinite(kickoff) || !game.startTimeUTC.endsWith('Z') ||
            typeof game.gameScheduleState !== 'string' || typeof game.gameState !== 'string' ||
     …5934 tokens truncated…GET',headers,redirect:'manual',signal:controller.signal});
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
