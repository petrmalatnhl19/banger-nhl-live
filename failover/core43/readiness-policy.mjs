// Proposed policy evaluated in shadow; does not grant authorization or send requests.
export const PROPOSED_POLICY=Object.freeze({maxEvidenceAgeMs:300000,scheduleGraceMs:2700000,executionGraceMs:2700000});
export function assessReadiness({source,execution,scheduledMs,checkedMs,now=Date.now(),policy=PROPOSED_POLICY}={}){
 const result=reason=>({reason,would_dispatch:reason==='candidate',dispatch:false,evidence_trusted:false});
 if(![now,scheduledMs,checkedMs].every(Number.isSafeInteger)||scheduledMs>checkedMs||checkedMs>now)return result('invalid_clock');
 if(![policy.maxEvidenceAgeMs,policy.scheduleGraceMs,policy.executionGraceMs].every(v=>Number.isSafeInteger(v)&&v>0))return result('invalid_policy');
 if(source?.supabase_ok!==true)return result('supabase_unavailable');
 if(execution?.active_or_queued!==false)return result('active_or_unknown');
 if(execution.execution_verified!==true)return result('execution_unknown');
 const fresh=t=>Number.isSafeInteger(t)&&t<=now&&now-t<=policy.maxEvidenceAgeMs;
 if(![checkedMs,source.supabase_checked_ms,execution.history_checked_ms].every(fresh))return result('expired_evidence');
 if(!Number.isSafeInteger(execution.last_execution_ms)||execution.last_execution_ms>now)return result('execution_unknown');
 if(!Number.isSafeInteger(execution.last_schedule_created_ms)||execution.last_schedule_created_ms>now)return result('schedule_unknown');
 if(now-execution.last_schedule_created_ms<policy.scheduleGraceMs)return result('schedule_recent');
 if(now-execution.last_execution_ms<policy.executionGraceMs)return result('execution_recent');
 if(source.source_fresh!==false)return result('source_fresh_or_unknown');
 return result('candidate');
}
