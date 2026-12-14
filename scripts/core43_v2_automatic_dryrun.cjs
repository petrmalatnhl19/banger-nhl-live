"use strict";
/* Prospective V2 monitor: CLI remains read-only; controlled writer is opt-in only. */
const {run:monitor}=require("./core43_scheduled_pregame_monitor.cjs");
const {inspectLiveShadowGame}=require("./core43_live_shadow_source_reader.cjs");
const {VERSION,hashRecord}=require("./core43_json_canonicalization.cjs");
const {insertOnce}=require("./core43_append_only_capture_writer.cjs");
const {archiveGate,inArchiveWindow}=require("./core43_archive_safety_gate.cjs");
async function run({url,key,now=new Date().toISOString(),fetchImpl=fetch,monitorImpl=monitor,inspectImpl=inspectLiveShadowGame,enabled=false,clock=()=>new Date().toISOString(),writerImpl=insertOnce}={}){
 if(!key)throw Error("missing_server_credentials");
 const readiness=await monitorImpl({url,key,now,fetchImpl});
 const games=[];
 for(const g of readiness.results||[]){
  const kickoff=Date.parse(g.kickoffAt);
  const window={verifiedGoaliePair:g.goalieDiagnostics?.verifiedBoth??null,baselineReady:typeof g.baselineReady==="boolean"?g.baselineReady:null,readinessSummary:g.readinessSummary??null,kickoffAt:g.kickoffAt??null,inArchiveWindow:Number.isFinite(kickoff)?inArchiveWindow(kickoff,Date.parse(now)):null};
  if(!g.ready){games.push({...window,gameId:g.gameId,awayTeam:g.awayTeam,homeTeam:g.homeTeam,ready:false,archiveEligible:false,archived:false,archiveBlockReason:g.archiveBlockReason||g.reason||"not_ready",reason:g.reason});continue;}
  const capture=await inspectImpl({url,key,gameId:g.gameId,awayTeam:g.awayTeam,homeTeam:g.homeTeam,asOf:now,now,fetchImpl});
  if(!capture.captured){games.push({...window,gameId:g.gameId,ready:false,archiveEligible:false,archived:false,archiveBlockReason:capture.reason||"capture_unavailable",reason:capture.reason||"capture_unavailable"});continue;}
  if(capture.record?.serializationVersion!==VERSION||capture.sha256!==hashRecord(capture.record))throw Error("v2_integrity_mismatch");
  // A verified digest is not evidence that the capture belongs to the requested game.
  if(String(capture.record.gameId)!==String(g.gameId)){
   games.push({...window,gameId:g.gameId,awayTeam:g.awayTeam,homeTeam:g.homeTeam,ready:false,archiveEligible:false,archived:false,writeReason:"capture_game_mismatch",archiveBlockReason:"capture_game_mismatch",reason:"capture_game_mismatch"});continue;
  }
  if(Number.isFinite(kickoff)&&(Date.parse(capture.record.kickoffAt)!==kickoff||capture.record.awayTeam!==g.awayTeam||capture.record.homeTeam!==g.homeTeam)){
   games.push({...window,gameId:g.gameId,awayTeam:g.awayTeam,homeTeam:g.homeTeam,ready:false,archiveEligible:false,archived:false,archiveBlockReason:"capture_schedule_mismatch",reason:"capture_schedule_mismatch"});continue;
  }
  const blocked=archiveGate(capture,now);
  let archived=false,writeReason=blocked||"writes_disabled";
  if(enabled===true&&!blocked){
   const writeTime=clock();
   const elapsed=Date.parse(writeTime)-Date.parse(now);
   const lateBlock=archiveGate(capture,writeTime);
   if(!Number.isFinite(elapsed)||elapsed<0||elapsed>60000)writeReason="stale_capture";
   else if(lateBlock)writeReason=lateBlock;
   else if(String(capture.record.gameId)!==String(g.gameId))writeReason="capture_game_mismatch";
   else {const saved=await writerImpl({url,key,result:capture,now:writeTime,enabled:true,fetchImpl});archived=saved.inserted===true;writeReason=archived?null:saved.reason||"not_inserted";}
  }
  games.push({...window,archiveEligible:!blocked,archived,writeReason,archiveBlockReason:blocked,gameId:g.gameId,awayTeam:g.awayTeam,homeTeam:g.homeTeam,ready:true,serializationVersion:VERSION,sha256:capture.sha256});
 }
 return {mode:enabled===true?"v2_controlled_capture":"v2_read_only_dry_run",generatedAt:now,serializationVersion:VERSION,checked:games.length,checkedInArchiveWindow:games.filter(g=>g.inArchiveWindow===true).length,verifiedGoaliePairsInWindow:games.filter(g=>g.inArchiveWindow===true&&g.verifiedGoaliePair===true).length,ready:games.filter(g=>g.ready).length,archiveEligible:games.filter(g=>g.archiveEligible).length,archived:games.filter(g=>g.archived).length,writesEnabled:enabled===true,games};
}
if(require.main===module)run({url:process.env.SUPABASE_URL,key:process.env.SUPABASE_SERVICE_ROLE_KEY})
 .then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={run};
