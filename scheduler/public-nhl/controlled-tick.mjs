// Integrated controlled-tick contract. No production binding or authorization is supplied here.
import {decide,validSHA} from './policy.mjs';
import {pilotDispatch} from './dispatch-pilot.mjs';
const blocked=reason=>({status:'blocked',reason});
function permitted(auth){
  return auth?.mode==='controlled'&&auth.enabled===true&&auth.approved===true&&
    auth.nativeSchedulesDisabled===true&&Number.isSafeInteger(auth.actorId)&&auth.actorId>0;
}
function samePlan(a,b){
  return a.action===b.action&&a.reason===b.reason&&a.pr===b.pr&&a.head===b.head;
}
export async function controlledTick({authorization,ledger,observe,firstObservation,firstObservedAt,readRun,send,clock=Date.now}){
  if(!permitted(authorization))return blocked('authorization_required');
  const current=ledger.getState().current;
  if(current!==null){
    if(current.status!=='acknowledged')return blocked('unresolved_reservation');
    // Read exact run from authenticated API; terminal evidence closes execution, not publication.
    const run=await readRun(current.runId);
    return ledger.reconcile(run,authorization.actorId,clock());
  }
  const first=firstObservation;
  const firstAt=firstObservedAt;
  if(!Number.isFinite(firstAt)||clock()-firstAt<0||clock()-firstAt>60_000)return blocked('first_observation_stale');
  const plan=decide(first,firstAt);
  if(!plan.action)return blocked(plan.reason);
  // Fresh, independent re-observation. Never dispatch a changed decision.
  const second=await observe();
  const secondAt=clock(),fresh=decide(second,secondAt);
  if(!validSHA(first.main)||first.main!==second.main||!samePlan(plan,fresh)||
     secondAt<firstAt||secondAt-firstAt>60_000)return blocked('observation_changed');
  if(!permitted(authorization))return blocked('authorization_changed');
  return pilotDispatch({plan:fresh,main:second.main,observedAt:secondAt,now:clock(),
    authorization,reserve:r=>ledger.reserve(r),
    send,
    record:r=>{if(!ledger.acknowledge(r))throw new Error('acknowledgement_not_persisted');}});
}
