// Read-only consolidated diagnostics; does not dispatch or authorize dispatch.
import {readStarterHistory,inspectActiveStarterRuns} from './github-history.mjs';
import {readVerifiedReceipt} from './receipt-reader.mjs';
export async function inspectImportExecution(fetcher,{token,now=Date.now()}={}){
 const fail=reason=>({import_current:null,execution_verified:false,active_or_queued:null,evidence_trusted:false,dispatch:false,reason});
 const history=await readStarterHistory(fetcher,{token,now});
 if(!history.history_complete)return fail(history.reason);
 if(history.active_or_queued)return {...fail('active_run'),active_or_queued:true};
 const active=await inspectActiveStarterRuns(fetcher,{token,now});
 if(active.active_or_queued!==false)return {...fail(active.reason),active_or_queued:active.active_or_queued};
 const ordinary=history.runs.filter(r=>r.status==='completed'&&r.conclusion==='success'&&r.display_title==='CORE43 starter feed'&&['schedule','push','workflow_dispatch'].includes(r.event)).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
 const latest=ordinary[0];
 if(!latest)return {...fail('no_regular_receipt'),active_or_queued:false};
 const result=await readVerifiedReceipt(fetcher,{token,attemptId:null,runId:String(latest.id),runAttempt:String(latest.run_attempt),event:latest.event,startedMs:Date.parse(latest.created_at),now});
 if(!result.ok)return {...fail(result.reason),active_or_queued:false};
 return {execution_verified:true,import_current:null,active_or_queued:false,evidence_trusted:false,dispatch:false,reason:'regular_execution_verified',last_execution_ms:result.receipt.completed_ms,last_schedule_created_ms:history.runs.filter(r=>r.event==='schedule').reduce((latest,r)=>Math.max(latest,Date.parse(r.created_at)),0)||null,history_checked_ms:now,new_data_verified:false};
}
