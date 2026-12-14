"use strict";
const assert=require("node:assert/strict");
const {spawnSync}=require("node:child_process");
const {mkdtempSync,readFileSync,rmSync}=require("node:fs");
const {tmpdir}=require("node:os");
const {join}=require("node:path");
const {pilot}=require("./core43_manual_prospective_archive_pilot.cjs");
const {VERSION,hashRecord}=require("./core43_json_canonicalization.cjs");
const timestamp="2026-11-27T19:15:00Z";
const kickoff="2026-11-27T20:00:00Z";
const schedule={game_id:123,away_team:"DAL",home_team:"MIN",kickoff_at:kickoff,fetched_at:"2026-11-27T14:00:00Z"};
const prediction={...schedule,core42_predicted_at:"2026-11-27T14:01:00Z",core42_away:2,core42_home:3};
function capture(overrides={}){
 const starterEvidence=[["DAL","1"],["MIN","2"]].map(([team_code,goalie_id])=>({
  game_id:overrides.gameId??"123",team_code,goalie_id,evidence_status:"confirmed",source_published_at:timestamp,verified_at:timestamp
 }));
 const record={
  schema:"core43_shadow_capture_v1",serializationVersion:VERSION,gameId:"123",
  awayTeam:"DAL",homeTeam:"MIN",kickoffAt:kickoff,predictedAt:timestamp,frozenAt:timestamp,
  production:false,persistable:false,experimental:true,calibrated:false,frozenBeforeKickoff:true,
  goalies:{away:{goalieId:1},home:{goalieId:2}},starterEvidence,...overrides
 };
 return {captured:true,record,sha256:hashRecord(record),provenance:{gsaxArchiveId:"source",baselineModel:"core42"}};
}
function testOwnerApproval(){
 const workflow=readFileSync(join(__dirname,"../.github/workflows/core43-manual-archive-pilot.yml"),"utf8");
 const step=workflow.split("- name: Verify explicit owner approval for this game")[1].split("      - uses:")[0];
 const guard=step.split("        run: |\n")[1];
 assert.match(step,/id: approval\s+if: inputs\.confirm_write/);
 assert.match(workflow,/CORE43_PILOT_WRITE: .*steps\.approval\.outputs\.approved == 'true'/);
 const dir=mkdtempSync(join(tmpdir(),"core43-approval-"));
 try {
  for (const [label,overrides,approved] of [
   ["owner confirms this game",{},true],
   ["missing confirmation",{WRITE_CONFIRMATION:""},false],
   ["confirmation for another game",{WRITE_CONFIRMATION:"WRITE-2026020532"},false],
   ["another actor",{GITHUB_ACTOR_ID:"22",TRIGGERING_ACTOR:"other"},false],
   ["another triggering actor",{TRIGGERING_ACTOR:"other"},false],
   ["rerun",{GITHUB_RUN_ATTEMPT:"2"},false],
   ["unresolved owner",{REPOSITORY_OWNER_ID:""},false],
  ]){
   const output=join(dir,"output");
   rmSync(output,{force:true});
   const env={...process.env,GITHUB_OUTPUT:output,GITHUB_STEP_SUMMARY:join(dir,"summary"),
    GITHUB_RUN_ATTEMPT:"1",GITHUB_RUN_ID:"100",CORE43_PILOT_GAME_ID:"2026020531",
    REPOSITORY_OWNER_ID:"11",GITHUB_ACTOR_ID:"11",TRIGGERING_ACTOR:"owner",
    GITHUB_REPOSITORY_OWNER:"owner",WRITE_CONFIRMATION:"WRITE-2026020531",...overrides};
   const result=spawnSync("bash",["-eo","pipefail","-c",guard],{env,encoding:"utf8"});
   if(result.error)throw result.error;
   assert.equal(result.status,approved?0:1,label);
   if(approved)assert.equal(readFileSync(output,"utf8"),"approved=true\n");
   else assert.throws(()=>readFileSync(output),{code:"ENOENT"});
  }
 }finally{
  rmSync(dir,{recursive:true,force:true});
 }
}
(async()=>{
 testOwnerApproval();
 await assert.rejects(()=>pilot({gameId:"bad",key:"x"}),/invalid_game_id/);
 await assert.rejects(()=>pilot({gameId:"123"}),/missing_server_credentials/);
 const calls=[];
 const fetchImpl=async(url,opts)=>{calls.push({url,method:opts.method||"GET"});return {ok:true,status:200,json:async()=>[]};};
 const r=await pilot({url:"https://example.supabase.co",key:"server-only",gameId:"123",enabled:true,now:()=>"2026-11-11T12:00:00Z",fetchImpl});
 assert.equal(r.inserted,false);assert.equal(r.reason,"no_upcoming_baseline_ready_game");
 assert.equal(r.diagnostics.checks.schedule,false);
 assert.deepEqual(r.diagnostics.reasons,["missing_valid_schedule"]);
 assert.equal(r.diagnostics.writes,0);
 assert.equal(calls.every(c=>c.method==="GET"),true);
 for(const scenario of [
  {label:"read only",enabled:false,reason:"dry_run_ready"},
  {label:"wrong game",changes:{gameId:"999"},reason:"capture_schedule_mismatch"},
  {label:"wrong puck drop",changes:{kickoffAt:"2026-11-27T20:01:00Z"},reason:"capture_schedule_mismatch"},
  {label:"window closed",writeTime:"2026-11-27T19:15:01Z",reason:"outside_archive_window"},
  {label:"clock reversed",writeTime:"2026-11-27T19:14:59Z",reason:"stale_capture"},
  {label:"valid write",posted:true,rpcResult:true},
  {label:"duplicate",posted:true,rpcResult:false,reason:"duplicate_capture"},
 ]){
  let posts=0,clockReads=0;
  const result=await pilot({url:"https://example.supabase.co",key:"test",gameId:"123",
   enabled:scenario.enabled??true,
   now:()=>clockReads++===0?timestamp:scenario.writeTime??timestamp,
   inspect:async()=>capture(scenario.changes),
   fetchImpl:async(url,opts)=>{
    const path=new URL(url).pathname;
    let rows;
    switch(path){
     case "/rest/v1/nhl_core43_schedule_snapshots": rows=[schedule];break;
     case "/rest/v1/nhl_prediction_archive": rows=[prediction];break;
     case "/rest/v1/rpc/core43_v2_archive_insert": {
      posts++;
      assert.equal(opts.method,"POST");
      const {archive_row}=JSON.parse(opts.body);
      assert.equal(archive_row.game_id,"123");
      assert.equal(archive_row.payload.serializationVersion,VERSION);
      assert.equal(archive_row.capture_sha256,hashRecord(archive_row.payload));
      rows=scenario.rpcResult;
      break;
     }
     default: throw Error("unexpected request "+path);
    }
    return {ok:true,status:200,json:async()=>rows};
   }
  });
  assert.equal(posts,scenario.posted?1:0,scenario.label);
  assert.equal(result.inserted,scenario.rpcResult===true,scenario.label);
  assert.equal(result.reason,scenario.reason,scenario.label);
 }
 console.log("CORE 4.3 manual pilot safeguards passed");
})().catch(e=>{console.error(e);process.exitCode=1});
