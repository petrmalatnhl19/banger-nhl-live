// Offline experiment only. Never imported by the deployed Worker.
import {COOLDOWN,WINDOW,MAX_ATTEMPTS} from './worker.mjs';

export function classify(observation,{pregame=false}={}) {
  const o=observation ?? {};
  if(o.enabled!==true)return 'disabled';
  if(o.cloudflare_ok!==true)return o.cloudflare_ok===false?'cloudflare_unavailable':'cloudflare_unknown';
  if(o.supabase_ok!==true)return o.supabase_ok===false?'supabase_unavailable':'supabase_unknown';
  if(o.github_rate_limited===true)return 'github_rate_limited';
  if(o.github_history_read_ok!==true)return o.github_history_read_ok===false?'github_unavailable':'github_unknown';
  if(o.github_rate_limited!==false)return 'github_rate_unknown';
  if(o.active_or_queued!==false)return o.active_or_queued===true?'active_or_queued':'queue_unknown';
  if(pregame)return o.evidence_trusted===true?'candidate':'untrusted_evidence';
  if(o.source_fresh===true&&o.import_current===true)return 'current_import';
  if(o.source_fresh!==false)return 'source_freshness_unknown_or_fresh';
  if(o.import_current!==false)return 'import_state_unknown_or_current';
  if(o.scheduled_run_missing!==true)return o.scheduled_run_missing===false?'stale_source_without_missing_run':'schedule_unknown';
  if(o.evidence_trusted!==true)return 'untrusted_evidence';
  return 'candidate';
}

// Synthetic decision receipts, not source publication timestamps.
export const DECISION_MAX_AGE_MS=15*60*1000;
export function validateDecisionTime(o,now){
  if(!Number.isSafeInteger(now)||now<0)return 'invalid_event';
  for(const key of ['github_checked_ms','supabase_checked_ms','cloudflare_checked_ms','schedule_checked_ms']){
    const t=o[key];
    if(!Number.isSafeInteger(t)||t<0)return 'missing_decision_time';
    if(t>now)return 'future_decision_time';
    if(now-t>DECISION_MAX_AGE_MS)return 'expired_decision_time';
  }
  return 'candidate';
}

// Dedicated disposable SQLite ledger, separate from the deployed namespace.
export function initSimulation(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS simulation_attempts (id TEXT PRIMARY KEY, created INTEGER NOT NULL, outcome TEXT NOT NULL)');
}

export function reserveSimulation(storage, observation, now) {
  const reason=classify(observation);
  if(reason!=='candidate')return reason;
  const id=observation.id;
  if(typeof id!=='string'||!/^\d{1,20}$/.test(id)||!Number.isSafeInteger(now)||now<0)return 'invalid_event';
  const timing=validateDecisionTime(observation,now);
  if(timing!=='candidate')return timing;
  return storage.transactionSync(()=>{
    const sql=storage.sql;
    const all=[...sql.exec('SELECT id, created, outcome FROM simulation_attempts ORDER BY created DESC')];
    if(all.some(a=>a.id===id))return 'duplicate';
    // Unknown outcomes cannot be bypassed by choosing a new request ID or waiting.
    if(all.some(a=>['reserved','uncertain'].includes(a.outcome)))return 'unresolved_previous_attempt';
    if(all.some(a=>a.created>now))return 'clock_reversed';
    const recent=all.filter(a=>a.created>now-WINDOW);
    if(recent.length>=MAX_ATTEMPTS)return 'limit';
    if(recent.length&&now-recent[0].created<COOLDOWN)return 'cooldown';
    sql.exec('INSERT INTO simulation_attempts VALUES (?, ?, ?)',id,now,'reserved');
    return 'reserved';
  });
}

// Only an in-memory/stub adapter is supplied by the offline test harness.
export async function runSimulation(storage, observation, now, adapter) {
  const reason=reserveSimulation(storage,observation,now);
  if(reason!=='reserved')return {reason,dispatch:false};
  try{
    await adapter(observation.id);
    storage.sql.exec('UPDATE simulation_attempts SET outcome = ? WHERE id = ?','simulated_success',observation.id);
    return {reason:'simulated_success',dispatch:false};
  }catch{
    // A crash before this write leaves 'reserved', which is also fail-closed.
    storage.sql.exec('UPDATE simulation_attempts SET outcome = ? WHERE id = ?','uncertain',observation.id);
    return {reason:'uncertain',dispatch:false};
  }
}

// Read-only synthetic reconciliation. Never clears a reservation or permits retry.
export function inspectRecovery(storage,id,evidence,now){
  const blocked=reason=>({reason,retry:false,dispatch:false});
  if(typeof id!=='string'||!/^\d{1,20}$/.test(id))return blocked('invalid_event');
  const row=[...storage.sql.exec('SELECT id, created, outcome FROM simulation_attempts WHERE id = ?',id)][0];
  if(!row||!['reserved','uncertain'].includes(row.outcome))return blocked('no_unresolved_attempt');
  const e=evidence??{};
  if(e.attempt_id!==id||e.evidence_trusted!==true||e.history_complete!==true)return blocked('unverified_recovery');
  const timing=validateDecisionTime(e,now);
  if(timing!=='candidate')return blocked(timing);
  if(['github_checked_ms','supabase_checked_ms','cloudflare_checked_ms','schedule_checked_ms'].some(k=>e[k]<row.created))return blocked('pre_attempt_evidence');
  if(typeof e.run_found!=='boolean'||typeof e.import_found!=='boolean'||typeof e.active_or_queued!=='boolean')return blocked('unknown_recovery');
  if((e.import_found||e.active_or_queued)&&!e.run_found)return blocked('contradictory_recovery');
  if(e.active_or_queued)return blocked('run_in_progress');
  if(e.run_found&&e.import_found)return blocked('completion_evidence_review_required');
  if(e.run_found)return blocked('run_without_import_review_required');
  return blocked('absence_not_proof_of_rejection');
}
