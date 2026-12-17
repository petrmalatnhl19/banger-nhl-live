"use strict";
/* Read-only, as-of goalie diagnostics. Never promotes a projection to verified evidence. */
const {buildIdentityResolver}=require("./core43_goalie_identity_resolver.cjs");
const validTime = value => typeof value === "string" && Number.isFinite(Date.parse(value));
function diagnoseGoalies({gameId, awayTeam, homeTeam, asOf, observations=[], identities=[], starterEvidence=[]}={}) {
 if (!gameId || !validTime(asOf) || !/^[A-Z]{3}$/.test(awayTeam||"") || !/^[A-Z]{3}$/.test(homeTeam||"") || awayTeam===homeTeam) throw Error("invalid_diagnostic_context");
 const cutoff=Date.parse(asOf);
 const resolve=buildIdentityResolver(identities);
 const sides=[["away",awayTeam],["home",homeTeam]].map(([side,teamCode])=>{
  const history=observations.filter(o=>String(o.game_id)===String(gameId) && o.team_code===teamCode && validTime(o.observed_at) && validTime(o.source_snapshot_at) && Date.parse(o.source_snapshot_at)<=Date.parse(o.observed_at) && Date.parse(o.observed_at)<=cutoff);
  history.sort((a,b)=>Date.parse(b.observed_at)-Date.parse(a.observed_at));
  const latest=history[0]||null;
  const sameTime=latest?history.filter(o=>Date.parse(o.observed_at)===Date.parse(latest.observed_at)):[];
  const conflict=sameTime.some(o=>o.goalie_name!==latest.goalie_name || o.observed_status!==latest.observed_status);
  const validObservation=latest && !conflict && ["projected","confirmed"].includes(latest.observed_status);
  const evidence=starterEvidence.filter(e=>String(e.game_id)===String(gameId) && e.team_code===teamCode && validTime(e.source_published_at) && validTime(e.verified_at) && Date.parse(e.source_published_at)<=Date.parse(e.verified_at) && Date.parse(e.verified_at)<=cutoff && e.evidence_status==="confirmed");
  // Match a unique identity and reject conflicting evidence, even if one ID matches.
  const identity=validObservation?resolve({teamCode,goalieName:latest.goalie_name,asOf:cutoff}):{goalieId:null,reason:null};
  const conflictingEvidence=new Set(evidence.map(e=>String(e.goalie_id))).size>1;
  const matching=identity.goalieId&&!conflictingEvidence?evidence.filter(e=>String(e.goalie_id)===identity.goalieId):[];
  return {side,teamCode,goalieName:validObservation?latest.goalie_name:null,observedStatus:validObservation?latest.observed_status:null,observedAt:validObservation?latest.observed_at:null,verifiedEvidence:matching.length>0,reason:!latest?"missing_pregame_observation":conflict?"conflicting_latest_observations":!validObservation?"invalid_latest_status":identity.reason?identity.reason:conflictingEvidence?"conflicting_verified_starter_evidence":!matching.length?"missing_matching_verified_starter_evidence":null};
 });
 return {gameId:String(gameId),asOf,mode:"read_only",sides,verifiedBoth:sides.every(s=>s.verifiedEvidence),writes:0};
}
module.exports={diagnoseGoalies};
