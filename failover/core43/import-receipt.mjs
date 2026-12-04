// Pure contract; no receipt is fabricated from workflow success or snapshot age.
export function validateImportReceipt(r,{attemptId,runId,runAttempt,startedMs,now,event='workflow_dispatch'}={}){
 const invalid=reason=>({verified:false,reason});
 const id=v=>typeof v==='string'&&/^\d{1,20}$/.test(v);
 if((attemptId!==null&&!id(attemptId))||!['schedule','push','workflow_dispatch'].includes(event)||(attemptId!==null&&event!=='workflow_dispatch')||!id(runId)||!id(runAttempt)||!Number.isSafeInteger(startedMs)||!Number.isSafeInteger(now)||startedMs>now)return invalid('invalid_context');
 if(r?.version!==1||r.attempt_id!==attemptId||r.run_id!==runId||r.run_attempt!==runAttempt||r.event!==event||r.ref!=='refs/heads/main')return invalid('identity_mismatch');
 if(!Number.isSafeInteger(r.completed_ms)||r.completed_ms<startedMs||r.completed_ms>now)return invalid('invalid_time');
 if(!Number.isSafeInteger(r.validated_count)||r.validated_count<0)return invalid('invalid_count');
 if(r.validated_count===0&&r.outcome==='no_valid_reports'&&r.inserted_count===null)return {verified:false,receipt_valid:true,execution_completed:true,new_data_verified:false,reason:'no_valid_reports'};
 if(r.validated_count>0&&r.outcome==='submission_acknowledged'&&r.inserted_count===null)return {verified:false,receipt_valid:true,execution_completed:true,new_data_verified:false,reason:'submission_not_independently_verified'};
 return invalid('invalid_outcome');
}
