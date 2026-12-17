"use strict";
/* Read-only CORE 4.3 evidence classifier. Never upgrades a projected starter to confirmed. */
const validTime = value => typeof value === "string" && Number.isFinite(Date.parse(value));
const {normalizeGoalieName:norm,validGoalieId}=require("./core43_goalie_identity_resolver.cjs");
function classifyStarter({gameId,teamCode,goalieName,goalieId,predictionAt,observations=[],evidence=[]} = {}) {
 const unavailable = reason => ({status:"unavailable",reason,production:false,persistable:false});
 if (!validTime(predictionAt) || !gameId || !/^[A-Z]{3}$/.test(teamCode||"") || !norm(goalieName) || !validGoalieId(goalieId))
  return unavailable("invalid_frozen_identity_or_time");
 const asOf = Date.parse(predictionAt);
 const verified = evidence.filter(x => String(x.game_id) === String(gameId) && x.team_code === teamCode &&
   validGoalieId(x.goalie_id) && validTime(x.source_published_at) &&
   validTime(x.verified_at) && Date.parse(x.source_published_at) <= Date.parse(x.verified_at) &&
   Date.parse(x.verified_at) <= asOf && x.evidence_status === "confirmed" &&
   typeof x.source_url === "string" && x.source_url.startsWith("https://"));
 const evidenceIds=new Set(verified.map(x=>String(x.goalie_id)));
 if(evidenceIds.size>1) return unavailable("conflicting_verified_starter_evidence");
 if(evidenceIds.size===1&&!evidenceIds.has(String(goalieId))) return unavailable("goalie_identity_mismatch");
 const candidates = observations.filter(x => String(x.game_id) === String(gameId) && x.team_code === teamCode &&
   validTime(x.observed_at) && validTime(x.source_snapshot_at) &&
   Date.parse(x.observed_at) <= asOf && Date.parse(x.source_snapshot_at) <= Date.parse(x.observed_at));
 candidates.sort((a,b) => Date.parse(b.observed_at)-Date.parse(a.observed_at));
 const latest = candidates[0];
 if (!latest) return verified.length ? {status:"ready_confirmed",reason:"verified_pregame_evidence",production:false,persistable:false} : unavailable("missing_pregame_observation");
 if (candidates.some(x => Date.parse(x.observed_at) === Date.parse(latest.observed_at) &&
   (norm(x.goalie_name) !== norm(latest.goalie_name) || x.observed_status !== latest.observed_status)))
  return unavailable("conflicting_latest_observations");
 if (norm(latest.goalie_name) !== norm(goalieName)) return unavailable("goalie_identity_mismatch");
 if (latest.observed_status !== "projected" && latest.observed_status !== "confirmed")
  return unavailable("unknown_starter_status");
 if (verified.length) return {status:"ready_confirmed",reason:"verified_pregame_evidence",production:false,persistable:false};
 return {status:"ready_projected",reason:latest.observed_status === "confirmed" ?
   "observed_confirmed_without_publication_evidence" : "pregame_projection",
   observedAt:latest.observed_at,production:false,persistable:false};
}
module.exports = {classifyStarter};
