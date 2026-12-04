// No automatic release until a durable, run-correlated import receipt exists.
import {validateDecisionTime} from './controlled-simulation.mjs';
export function reconcileDispatch(storage,id,evidence,now){
 const blocked=reason=>({reason,release:false,retry:false});
 if(typeof id!=='string'||!/^\d{1,20}$/.test(id))return blocked('invalid_id');
 const row=[...storage.sql.exec('SELECT id, created, outcome FROM dispatch_attempts WHERE id = ?',id)][0];
 if(!row)return blocked('unknown_attempt');
 const e=evidence??{};
 if(e.attempt_id!==id||e.evidence_trusted!==true||e.history_complete!==true)return blocked('unverified_evidence');
 const timing=validateDecisionTime(e,now);
 if(timing!=='candidate')return blocked(timing);
 if(['github_checked_ms','supabase_checked_ms','cloudflare_checked_ms','schedule_checked_ms'].some(k=>e[k]<row.created))return blocked('pre_attempt_evidence');
 if(e.active_or_queued!==false)return blocked('active_or_unknown');
 if(e.run_found!==true)return blocked('absence_not_proof');
 if(e.run_conclusion!=='success')return blocked('run_not_successful');
 if(typeof e.run_id!=='string'||!/^\d+$/.test(e.run_id)||e.import_run_id!==e.run_id||e.import_attempt_id!==id||e.import_verified!==true)return blocked('missing_correlated_import');
 if(!Number.isSafeInteger(e.import_completed_ms)||e.import_completed_ms<row.created||e.import_completed_ms>now)return blocked('invalid_import_time');
 return blocked('correlated_completion_requires_review');
}

import {readVerifiedReceipt} from './receipt-reader.mjs';
// This function is not yet exposed to the scheduled Worker. All closure
// decisions come from reading actual GitHub run and artifact evidence.
export async function verifyAndCloseAttempt(storage,fetcher,{id,runId,runAttempt,actorId,token,now=Date.now()}={}){
 const fail=reason=>({reason,release:false,retry:false});
 const attempt=[...storage.sql.exec('SELECT id, created, outcome FROM dispatch_attempts WHERE id = ?',id)][0];
 if(!attempt)return fail('unknown_attempt');
 if(!['reserved','accepted','uncertain','run_discovered','run_queued','run_in_progress','run_completed'].includes(attempt.outcome))return fail('already_closed_or_unknown');
 const verified=await readVerifiedReceipt(fetcher,{token,attemptId:id,runId,runAttempt,actorId,startedMs:attempt.created,now});
 if(!verified.ok)return fail(verified.reason);
 return storage.transactionSync(()=>{
  const sql=storage.sql;
  const current=[...sql.exec('SELECT id, created, outcome FROM dispatch_attempts WHERE id = ?',id)][0];
  if(!current||current.created!==attempt.created||!['reserved','accepted','uncertain','run_discovered','run_queued','run_in_progress','run_completed'].includes(current.outcome))return fail('attempt_changed');
  sql.exec('CREATE TABLE IF NOT EXISTS verified_dispatch_receipts (attempt_id TEXT PRIMARY KEY, run_id TEXT UNIQUE NOT NULL, artifact_id TEXT UNIQUE NOT NULL, digest TEXT NOT NULL, receipt TEXT NOT NULL)');
  if([...sql.exec('SELECT attempt_id FROM verified_dispatch_receipts WHERE run_id = ? OR artifact_id = ?',runId,verified.artifact_id)].length)return fail('receipt_already_used');
  const outcome=verified.receipt.outcome==='no_valid_reports'?'completed_no_valid_reports':'completed_submission_acknowledged';
  sql.exec('INSERT INTO verified_dispatch_receipts VALUES (?, ?, ?, ?, ?)',id,runId,verified.artifact_id,verified.digest,JSON.stringify(verified.receipt));
  sql.exec('UPDATE dispatch_attempts SET outcome = ? WHERE id = ?',outcome,id);
  sql.exec('INSERT INTO dispatch_audit VALUES (?, ?, ?, ?)',id,now,outcome,JSON.stringify({run_id:runId,run_attempt:runAttempt,artifact_id:verified.artifact_id,new_data_verified:false}));
  return {reason:outcome,release:true,retry:false,new_data_verified:false};
 });
}

import {readStarterHistory} from './github-history.mjs';
// Discover existing attempts only; never sends a dispatch or retries.
export async function inspectPendingAttempt(storage,fetcher,{token,actorId,now=Date.now()}={}){
 const fail=reason=>({reason,release:false,retry:false});
 const open=[...storage.sql.exec("SELECT id, created, outcome FROM dispatch_attempts WHERE outcome NOT IN ('completed_no_valid_reports','completed_submission_acknowledged')")];
 if(open.length===0)return fail('no_open_attempt');
 if(open.length!==1)return fail('multiple_open_attempts');
 const attempt=open[0];
 if(typeof actorId!=='string'||!/^[1-9][0-9]{0,19}$/.test(actorId)||!Number.isSafeInteger(now)||attempt.created>now)return fail('configuration');
 if(now-attempt.created>86400000)return fail('manual_review_required');
 const history=await readStarterHistory(fetcher,{token,now,sinceMs:Math.floor(attempt.created/1000)*1000});
 if(!history.history_complete)return fail(history.reason);
 const matches=history.runs.filter(r=>r.display_title==='CORE43 failover '+attempt.id);
 if(matches.length!==1)return fail(matches.length?'ambiguous_attempt':'absence_not_proof');
 const run=matches[0];
 if(run.event!=='workflow_dispatch'||String(run.actor?.id)!==actorId||String(run.triggering_actor?.id)!==actorId||!Number.isSafeInteger(run.run_attempt)||run.run_attempt!==1)return fail('manual_review_required');
 const next=run.status==='completed'?'run_completed':run.status==='in_progress'?'run_in_progress':['queued','requested','waiting','pending'].includes(run.status)?'run_queued':'run_discovered';
 const rank={reserved:0,accepted:0,uncertain:0,run_discovered:1,run_queued:2,run_in_progress:3,run_completed:4};
 const saved=storage.transactionSync(()=>{
  const sql=storage.sql;
  const current=[...sql.exec('SELECT id, created, outcome FROM dispatch_attempts WHERE id = ?',attempt.id)][0];
  if(!current||current.created!==attempt.created||!(current.outcome in rank))return false;
  sql.exec('CREATE TABLE IF NOT EXISTS dispatch_run_identity (attempt_id TEXT PRIMARY KEY, run_id TEXT UNIQUE NOT NULL, run_attempt TEXT NOT NULL)');
  const prior=[...sql.exec('SELECT run_id, run_attempt FROM dispatch_run_identity WHERE attempt_id = ?',attempt.id)][0];
  if(prior&&(prior.run_id!==String(run.id)||prior.run_attempt!==String(run.run_attempt)))return false;
  if(!prior)sql.exec('INSERT INTO dispatch_run_identity VALUES (?, ?, ?)',attempt.id,String(run.id),String(run.run_attempt));
  if(rank[next]>rank[current.outcome]){
   sql.exec('UPDATE dispatch_attempts SET outcome = ? WHERE id = ?',next,attempt.id);
   sql.exec('INSERT INTO dispatch_audit VALUES (?, ?, ?, ?)',attempt.id,now,next,JSON.stringify({run_id:String(run.id),run_attempt:String(run.run_attempt)}));
  }
  return true;
 });
 if(!saved)return fail('attempt_changed');
 if(next!=='run_completed')return fail(next);
 if(run.conclusion!=='success')return fail('manual_review_required');
 return verifyAndCloseAttempt(storage,fetcher,{id:attempt.id,runId:String(run.id),runAttempt:String(run.run_attempt),actorId,token,now});
}
