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
 if(!['reserved','accepted','uncertain'].includes(attempt.outcome))return fail('already_closed_or_unknown');
 const verified=await readVerifiedReceipt(fetcher,{token,attemptId:id,runId,runAttempt,actorId,startedMs:attempt.created,now});
 if(!verified.ok)return fail(verified.reason);
 return storage.transactionSync(()=>{
  const sql=storage.sql;
  const current=[...sql.exec('SELECT id, created, outcome FROM dispatch_attempts WHERE id = ?',id)][0];
  if(!current||current.created!==attempt.created||!['reserved','accepted','uncertain'].includes(current.outcome))return fail('attempt_changed');
  sql.exec('CREATE TABLE IF NOT EXISTS verified_dispatch_receipts (attempt_id TEXT PRIMARY KEY, run_id TEXT UNIQUE NOT NULL, artifact_id TEXT UNIQUE NOT NULL, digest TEXT NOT NULL, receipt TEXT NOT NULL)');
  if([...sql.exec('SELECT attempt_id FROM verified_dispatch_receipts WHERE run_id = ? OR artifact_id = ?',runId,verified.artifact_id)].length)return fail('receipt_already_used');
  const outcome=verified.receipt.outcome==='no_valid_reports'?'completed_no_valid_reports':'completed_submission_acknowledged';
  sql.exec('INSERT INTO verified_dispatch_receipts VALUES (?, ?, ?, ?, ?)',id,runId,verified.artifact_id,verified.digest,JSON.stringify(verified.receipt));
  sql.exec('UPDATE dispatch_attempts SET outcome = ? WHERE id = ?',outcome,id);
  sql.exec('INSERT INTO dispatch_audit VALUES (?, ?, ?, ?)',id,now,outcome,JSON.stringify({run_id:runId,run_attempt:runAttempt,artifact_id:verified.artifact_id,new_data_verified:false}));
  return {reason:outcome,release:true,retry:false,new_data_verified:false};
 });
}
