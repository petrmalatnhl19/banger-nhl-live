// Isolated dispatch contract for a future controlled pilot.
// Intentionally NOT imported by the deployed shadow Worker. The injected reserve()
// must atomically persist an unresolved reservation before send(); never auto-retry.
import {REPO,JOBS,validSHA} from './policy.mjs';

export function dispatchRequest(action) {
  if(typeof action!=='string'||!Object.hasOwn(JOBS,action))throw new Error('unsupported_workflow');
  const job=JOBS[action];
  return {url:'https://api.github.com/repos/'+REPO+'/actions/workflows/'+job.file+'/dispatches',
    method:'POST',apiVersion:'2026-03-10',body:{ref:'main',inputs:{[job.input]:true}}};
}

export async function pilotDispatch({plan,main,observedAt,now,authorization,reserve,send,record}) {
  if(authorization?.mode!=='controlled'||authorization?.enabled!==true||
     authorization?.nativeSchedulesDisabled!==true||authorization?.approved!==true)
    return {status:'blocked',reason:'authorization_required'};
  if(!validSHA(main)||!Number.isFinite(observedAt)||!Number.isFinite(now)||
     now-observedAt<0||now-observedAt>60_000||
     !plan||typeof plan.action!=='string'||!Object.hasOwn(JOBS,plan.action))
    return {status:'blocked',reason:'invalid_or_stale_plan'};
  const request=dispatchRequest(plan.action);
  const reservation={main,action:plan.action,requestedAt:now};
  if(await reserve(reservation)!==true)return {status:'blocked',reason:'unresolved_reservation'};
  // A crash/timeout/invalid response leaves the reservation unresolved. No retry.
  let response;
  try { response=await send(request); }
  catch { return {status:'uncertain',reason:'dispatch_transport_error'}; }
  let receipt;
  try { receipt=response.status===200?await response.json():null; }
  catch { return {status:'uncertain',reason:'invalid_dispatch_receipt'}; }
  if(!Number.isSafeInteger(receipt?.workflow_run_id)||receipt.workflow_run_id<=0)
    return {status:'uncertain',reason:'missing_confirmed_run_id'};
  const result={status:'acknowledged',runId:receipt.workflow_run_id};
  await record({...reservation,...result});
  return result; // Acknowledged is NOT executed or published.
}
