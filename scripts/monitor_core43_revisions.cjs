/* CORE 4.3 read-only pregame eligibility monitor.
 * Deliberately does not calculate goals or write a revision.
 */
"use strict";
const {proposeRevision}=require("../core43-revision-gate.js");
function evaluateCandidates({predictions=[],schedules=[],evidence=[],now}={}){
 if(typeof now!=="string"||!Number.isFinite(Date.parse(now)))throw Error("invalid_asof");
 const byGame=new Map();
 for(const schedule of schedules){
  const id=String(schedule.game_id),previous=byGame.get(id);
  // If snapshots disagree, do not guess which schedule is authoritative.
  if(previous&&(previous.kickoff_at!==schedule.kickoff_at||previous.away_team!==schedule.away_team||previous.home_team!==schedule.home_team)){
   byGame.set(id,{conflicting:true});continue;
  }
  if(!previous)byGame.set(id,schedule);
 }
 return predictions.map(prediction=>{
  const schedule=byGame.get(String(prediction.game_id));
  if(!schedule)return {gameId:prediction.game_id,eligible:false,reason:"missing_schedule"};
  if(schedule.conflicting)return {gameId:prediction.game_id,eligible:false,reason:"conflicting_schedule_snapshots"};
  const decision=proposeRevision({prediction,schedule,evidence,asOf:now,model:"core41"});
  return {gameId:prediction.game_id,eligible:decision.eligible,reason:decision.reason,
   proposal:decision.eligible?decision.proposal:undefined};
 });
}
async function readTable(url,key,table,query,fetchImpl=fetch){
 const response=await fetchImpl(url+"/rest/v1/"+table+"?"+query,{headers:{apikey:key,Authorization:"Bearer "+key}});
 if(!response.ok)throw Error("read_failed_"+table+"_"+response.status);
 return response.json();
}
async function readAll(url,key,table,query,order,fetchImpl=fetch){
 const all=[];
 for(let offset=0;offset<100000;offset+=500){
  const rows=await readTable(url,key,table,query+"&order="+order+"&limit=500&offset="+offset,fetchImpl);
  if(!Array.isArray(rows)||rows.length>500)throw Error("invalid_page_"+table);
  all.push(...rows);
  if(rows.length<500)return all;
 }
 throw Error("pagination_limit_"+table);
}
async function main(){
 const url=(process.env.SUPABASE_URL||"").replace(/\/$/,""),key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)||!key)throw Error("missing_server_credentials");
 const now=new Date().toISOString();
 const [predictions,schedules,evidence]=await Promise.all([
  readAll(url,key,"nhl_prediction_archive","select=game_id,away_team,home_team,core41_predicted_at&core41_predicted_at=not.is.null","game_id.asc"),
  readAll(url,key,"nhl_core43_schedule_snapshots","select=game_id,away_team,home_team,kickoff_at&kickoff_at=gt."+encodeURIComponent(now)+"&fetched_at=lte."+encodeURIComponent(now),"game_id.asc,fetched_at.asc"),
  readAll(url,key,"core43_verified_starter_evidence","select=game_id,team_code,goalie_id,evidence_status,source_name,source_url,source_published_at,verified_at&verified_at=lte."+encodeURIComponent(now),"id.asc")
 ]);
 const active=new Set(schedules.map(s=>String(s.game_id)));
 const results=evaluateCandidates({predictions:predictions.filter(p=>active.has(String(p.game_id))),schedules,evidence,now});
 console.log(JSON.stringify({asOf:now,mode:"read_only",scanned:results.length,eligible:results.filter(r=>r.eligible).length,
  results},null,2));
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={evaluateCandidates,readTable,readAll};
