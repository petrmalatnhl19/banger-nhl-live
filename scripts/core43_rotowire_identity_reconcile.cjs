/* Read-only, as-of identity reconciliation for archived RotoWire observations.
 * Identity mapping is NOT evidence of a confirmed starter at prediction time.
 */
"use strict";
const validTime=x=>typeof x==="string"&&Number.isFinite(Date.parse(x));
const {buildIdentityResolver}=require("./core43_goalie_identity_resolver.cjs");
function reconcileIdentities({observations=[],identities=[],asOf}={}){
 const cutoff=asOf===undefined?null:validTime(asOf)?Date.parse(asOf):NaN;
 if(Number.isNaN(cutoff))throw Error("invalid_asof");
 const resolve=buildIdentityResolver(identities);
 return observations.filter(o=>o&&["confirmed","projected"].includes(o.observed_status)).map(o=>{
  const observed=validTime(o.observed_at)?Date.parse(o.observed_at):NaN;
  const snapshot=validTime(o.source_snapshot_at)?Date.parse(o.source_snapshot_at):NaN;
  const freeze=cutoff===null?observed:cutoff;
  const validObservation=Number.isFinite(observed)&&Number.isFinite(snapshot)&&snapshot<=observed&&observed<=freeze;
  const identity=validObservation?resolve({teamCode:o.team_code,goalieName:o.goalie_name,asOf:freeze}):{goalieId:null,reason:"invalid_or_late_observation"};
  const {goalieId,reason}=identity;
  return {gameId:o.game_id,teamCode:o.team_code,goalieName:o.goalie_name,goalieId,
   observedAt:o.observed_at,sourceSnapshotAt:o.source_snapshot_at,
   identityResolved:!!goalieId,reason,observedStatus:o.observed_status,
   verifiedStarter:false,eligibleForPromotion:false};
 });
}
module.exports={reconcileIdentities};
