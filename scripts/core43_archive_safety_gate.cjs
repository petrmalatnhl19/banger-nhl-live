"use strict";
const {VERSION,hashRecord}=require("./core43_json_canonicalization.cjs");
function bindStarterEvidence(result,rows){
 if(!result?.captured||result.record?.serializationVersion!==VERSION||result.sha256!==hashRecord(result.record))return result;
 const r=result.record,p=Date.parse(r.predictedAt);
 const starterEvidence=(rows||[]).filter(e=>String(e.game_id)===String(r.gameId)&&[r.awayTeam,r.homeTeam].includes(e.team_code)&&e.evidence_status==="confirmed"&&typeof e.source_published_at==="string"&&typeof e.verified_at==="string"&&Date.parse(e.source_published_at)<=Date.parse(e.verified_at)&&Date.parse(e.verified_at)<=p).map(e=>({game_id:String(e.game_id),team_code:e.team_code,goalie_id:String(e.goalie_id),evidence_status:e.evidence_status,source_published_at:e.source_published_at,verified_at:e.verified_at})).sort((a,b)=>JSON.stringify(a)<JSON.stringify(b)?-1:JSON.stringify(a)>JSON.stringify(b)?1:0);
 const record={...r,starterEvidence};
 return {...result,record,sha256:hashRecord(record)};
}
function inArchiveWindow(kickoffMs,checkedMs){
 const lead=kickoffMs-checkedMs;
 return lead>=2700000&&lead<=4500000;
}
function archiveGate(result,now){
 const r=result?.record;
 if(result?.captured!==true||!r||r.serializationVersion!==VERSION||hashRecord(r)!==result.sha256)return "invalid_v2_capture";
 const k=Date.parse(r.kickoffAt),p=Date.parse(r.predictedAt),f=Date.parse(r.frozenAt),w=Date.parse(now);
 if(![k,p,f,w].every(Number.isFinite)||p>f||f>w||w-f>120000||[p,f,w].some(t=>!inArchiveWindow(k,t)))return "outside_archive_window";
 if(!Array.isArray(r.starterEvidence))return "missing_bound_starter_evidence";
 if(r.awayTeam===r.homeTeam||String(r.goalies?.away?.goalieId)===String(r.goalies?.home?.goalieId))return "invalid_goalie_pair";
 for(const side of ["away","home"]){
  const id=r.goalies?.[side]?.goalieId,team=r[side+"Team"];
  if(r.starterEvidence.some(e=>String(e.game_id)===String(r.gameId)&&e.team_code===team&&e.evidence_status==="confirmed"&&String(e.goalie_id)!==String(id)))return side+"_conflicting_starter";
  if(!id||!team||!r.gameId||!r.starterEvidence.some(e=>String(e.game_id)===String(r.gameId)&&e.team_code===team&&String(e.goalie_id)===String(id)&&e.evidence_status==="confirmed"&&Number.isFinite(Date.parse(e.source_published_at))&&Number.isFinite(Date.parse(e.verified_at))&&Date.parse(e.source_published_at)<=Date.parse(e.verified_at)&&Date.parse(e.verified_at)<=p))return side+"_missing_verified_starter";
 }
 return null;
}
module.exports={archiveGate,bindStarterEvidence,inArchiveWindow};
