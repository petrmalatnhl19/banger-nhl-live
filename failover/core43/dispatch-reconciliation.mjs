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
