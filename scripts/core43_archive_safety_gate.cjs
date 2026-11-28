"use strict";
const {VERSION,hashRecord}=require("./core43_json_canonicalization.cjs");
function archiveGate(result,now){
 const r=result?.record;
 if(!result?.captured||!r||r.serializationVersion!==VERSION||hashRecord(r)!==result.sha256)return "invalid_v2_capture";
 const k=Date.parse(r.kickoffAt),p=Date.parse(r.predictedAt),f=Date.parse(r.frozenAt),w=Date.parse(now);
 if(![k,p,f,w].every(Number.isFinite)||p>f||f>w||w-f>120000||[p,f,w].some(t=>k-t<2700000||k-t>4500000))return "outside_archive_window";
 for(const side of ["away","home"]){
  const id=r.goalies?.[side]?.goalieId,team=r[side+"Team"];
  if(!id||!team||!r.gameId||!(result.starterEvidence||[]).some(e=>String(e.game_id)===String(r.gameId)&&e.team_code===team&&String(e.goalie_id)===String(id)&&e.evidence_status==="confirmed"&&Number.isFinite(Date.parse(e.source_published_at))&&Number.isFinite(Date.parse(e.verified_at))&&Date.parse(e.source_published_at)<=Date.parse(e.verified_at)&&Date.parse(e.verified_at)<=p))return side+"_missing_verified_starter";
 }
 return null;
}
module.exports={archiveGate};
