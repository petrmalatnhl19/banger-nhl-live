// Internal controlled scheduler. Never accepts caller-supplied evidence.
import {observeViaEndpoint} from './production-observation.mjs';
import {inspectImportExecution} from './import-execution-observation.mjs';
import {inspectActiveStarterRuns} from './github-history.mjs';
import {inspectPendingAttempt} from './dispatch-reconciliation.mjs';
import {coordinateDispatch} from './dispatch-coordinator.mjs';
import {assessReadiness} from './readiness-policy.mjs';
export const CONTROLLED_POLICY_VERSION='core43-pilot-v1';
const SLOT=900000;
export async function runControlledTick(storage,env,fetcher,scheduledMs,clock=Date.now){
 const blocked=reason=>({reason,dispatch:false});
 if(env.MODE!=='controlled_failover'||env.CORE43_FAILOVER_ENABLED!=='yes'||env.CORE43_FAILOVER_POLICY!==CONTROLLED_POLICY_VERSION)return blocked('disabled');
 if(typeof env.GITHUB_DISPATCH_TOKEN!=='string'||!env.GITHUB_DISPATCH_TOKEN.trim()||typeof env.GITHUB_HISTORY_TOKEN!=='string'||!env.GITHUB_HISTORY_TOKEN.trim()||typeof env.CORE43_DISPATCH_ACTOR_ID!=='string'||!/^[1-9][0-9]{0,19}$/.test(env.CORE43_DISPATCH_ACTOR_ID))return blocked('configuration');
 const checked=clock();
 if(!Number.isSafeInteger(scheduledMs)||scheduledMs<=0||scheduledMs>checked)return blocked('invalid_slot');
 const slotMs=Math.floor(scheduledMs/SLOT)*SLOT;
 if(slotMs<=0||checked-slotMs>300000)return blocked('invalid_slot');
 const pending=await inspectPendingAttempt(storage,fetcher,{token:env.GITHUB_HISTORY_TOKEN,actorId:env.CORE43_DISPATCH_ACTOR_ID,now:checked});
 if(pending.reason!=='no_open_attempt')return blocked(pending.reason);
 const source=await observeViaEndpoint(fetcher,{token:env.CORE43_OBSERVER_TOKEN,now:clock()});
 const execution=await inspectImportExecution(fetcher,{token:env.GITHUB_HISTORY_TOKEN,now:clock()});
 const ready=assessReadiness({source,execution,scheduledMs,checkedMs:checked,now:clock()});
 if(!ready.would_dispatch)return blocked(ready.reason);
 // Recheck the queue immediately before reservation; workflow concurrency
 // remains the independent last line of defense against schedule races.
 const queue=await inspectActiveStarterRuns(fetcher,{token:env.GITHUB_HISTORY_TOKEN,now:clock()});
 if(queue.active_or_queued!==false)return blocked('active_or_unknown');
 const now=clock();
 if(!assessReadiness({source,execution,scheduledMs,checkedMs:checked,now}).would_dispatch)return blocked('expired_evidence');
 const observation={id:String(slotMs),enabled:true,cloudflare_ok:true,supabase_ok:true,github_rate_limited:false,github_history_read_ok:true,active_or_queued:false,source_fresh:false,import_current:false,scheduled_run_missing:true,evidence_trusted:true,github_checked_ms:queue.checked_ms,supabase_checked_ms:source.supabase_checked_ms,cloudflare_checked_ms:checked,schedule_checked_ms:execution.history_checked_ms};
 // import_current describes execution recency only, not freshness/new data.
 const result=await coordinateDispatch(storage,observation,{enabled:true,token:env.GITHUB_DISPATCH_TOKEN,fetcher,now});
 return {reason:result.state,attempt_id:result.id??null,dispatch:['accepted','uncertain'].includes(result.state),new_data_verified:false};
}
