"use strict";
/* Manual prospective pilot only. Scheduled automatic writes remain disabled. */
const {fetchRows}=require("./core43_supabase_readonly_report.cjs");
const {discoverUpcomingGames}=require("./core43_scheduled_pregame_monitor.cjs");
const {inspectLiveShadowGame}=require("./core43_live_shadow_source_reader.cjs");
const {insertOnce}=require("./core43_append_only_capture_writer.cjs");
const {archiveGate,inArchiveWindow}=require("./core43_archive_safety_gate.cjs");
const {explain}=require("./core43_pilot_readiness_explainer.cjs");
async function pilot({url,key,gameId,enabled=false,now=()=>new Date().toISOString(),fetchImpl=fetch,inspect=inspectLiveShadowGame}={}){
 if(!/^\d+$/.test(String(gameId??"")))throw Error("invalid_game_id");
 if(!key)throw Error("missing_server_credentials");
 const timestamp=now();
 const [schedules,predictions]=await Promise.all([
  fetchRows({url,key,table:"nhl_core43_schedule_snapshots",select:"game_id,away_team,home_team,kickoff_at,fetched_at",gameId:String(gameId),fetchImpl}),
  fetchRows({url,key,table:"nhl_prediction_archive",select:"game_id,away_team,home_team,core42_predicted_at,core42_away,core42_home",gameId:String(gameId),fetchImpl})
 ]);
 const matches=discoverUpcomingGames({schedules,predictions,now:timestamp,horizonMinutes:180}).filter(g=>g.gameId===String(gameId));
 if(matches.length!==1||!matches[0].baselineReady){
  const diagnostics=await explain({url,key,gameId,now:timestamp,fetchImpl});
  return {gameId:String(gameId),checkedAt:timestamp,inserted:false,reason:matches[0]?.reason||"no_upcoming_baseline_ready_game",mode:"manual_pilot",diagnostics};
 }
 const game=matches[0];
 const decision={gameId:game.gameId,awayTeam:game.awayTeam,homeTeam:game.homeTeam,kickoffAt:game.kickoffAt,checkedAt:timestamp,mode:"manual_pilot"};
 const kickoff=Date.parse(game.kickoffAt);
 if(!inArchiveWindow(kickoff,Date.parse(timestamp)))return {...decision,inserted:false,reason:"outside_archive_window"};
 const result=await inspect({url,key,gameId:game.gameId,awayTeam:game.awayTeam,homeTeam:game.homeTeam,asOf:timestamp,now:timestamp,fetchImpl});
 if(!result.captured)return {...decision,inserted:false,reason:result.reason};
 const blocked=archiveGate(result,timestamp);
 if(blocked)return {...decision,inserted:false,reason:blocked};
 const record=result.record;
 if(String(record.gameId)!==game.gameId||record.awayTeam!==game.awayTeam||record.homeTeam!==game.homeTeam||Date.parse(record.kickoffAt)!==kickoff){
  return {...decision,inserted:false,reason:"capture_schedule_mismatch"};
 }
 const capture={...decision,serializationVersion:record.serializationVersion,captureSha256:result.sha256};
 if(enabled!==true)return {...capture,inserted:false,reason:"dry_run_ready"};
 // Recheck wall clock immediately before the only allowed write.
 const writeTime=now();
 const elapsed=Date.parse(writeTime)-Date.parse(timestamp);
 if(!Number.isFinite(elapsed)||elapsed<0||elapsed>60000)return {...capture,inserted:false,reason:"stale_capture"};
 const lateBlock=archiveGate(result,writeTime);
 if(lateBlock)return {...capture,inserted:false,reason:lateBlock};
 const saved=await insertOnce({url,key,result,now:writeTime,enabled:true,fetchImpl});
 return {...capture,...saved,writeAttemptedAt:writeTime};
}
if(require.main===module)pilot({url:process.env.SUPABASE_URL,key:process.env.SUPABASE_SERVICE_ROLE_KEY,gameId:process.env.CORE43_PILOT_GAME_ID,enabled:process.env.CORE43_PILOT_WRITE==="I_CONFIRM_EXPERIMENTAL_INSERT"}).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={pilot};
