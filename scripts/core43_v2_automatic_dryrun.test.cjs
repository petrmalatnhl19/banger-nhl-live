"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {run}=require("./core43_v2_automatic_dryrun.cjs");
const {VERSION,hashRecord}=require("./core43_json_canonicalization.cjs");
const now="2026-11-27T19:00:00Z";
test("ready V2 capture is verified but never persisted",async()=>{
 const record={serializationVersion:VERSION,gameId:"123",nested:{z:1,a:2}};
 let inspected=0;
 const result=await run({key:"test",url:"https://example.supabase.co",now,
  monitorImpl:async()=>({results:[{gameId:"123",awayTeam:"DAL",homeTeam:"MIN",ready:true}]}),
  inspectImpl:async()=>{inspected++;return {captured:true,record,sha256:hashRecord(record)};}});
 assert.equal(inspected,1);
 assert.equal(result.ready,1);
 assert.equal(result.archived,0);
 assert.equal(result.writesEnabled,false);
 assert.equal(result.games[0].sha256,hashRecord(record));
});
test("unready game does not attempt a capture",async()=>{
 const result=await run({key:"test",now,
  monitorImpl:async()=>({results:[{gameId:"456",ready:false,reason:"missing_baseline"}]}),
  inspectImpl:async()=>{throw Error("must_not_run");}});
 assert.equal(result.ready,0);
 assert.equal(result.games[0].reason,"missing_baseline");
});
test("rejects mismatched digest and legacy V1",async()=>{
 for(const record of [{serializationVersion:VERSION,gameId:"1"},{gameId:"1"}]){
  await assert.rejects(run({key:"test",now,
   monitorImpl:async()=>({results:[{gameId:"1",ready:true}]}),
   inspectImpl:async()=>({captured:true,record,sha256:"bad"})}),/v2_integrity_mismatch/);
 }
});

test("archive gate requires both timely matching starters and window",()=>{
 const {archiveGate}=require("./core43_archive_safety_gate.cjs");
 const record={serializationVersion:VERSION,gameId:"123",awayTeam:"DAL",homeTeam:"MIN",kickoffAt:"2026-11-27T20:00:00Z",predictedAt:now,frozenAt:now,goalies:{away:{goalieId:1},home:{goalieId:2}}};
 const evidence=(team,id)=>({game_id:"123",team_code:team,goalie_id:id,evidence_status:"confirmed",source_published_at:now,verified_at:now});
 const result={captured:true,record,sha256:hashRecord(record),starterEvidence:[evidence("DAL",1),evidence("MIN",2)]};
 assert.equal(archiveGate(result,now),null);
 assert.equal(archiveGate({...result,starterEvidence:result.starterEvidence.slice(0,1)},now),"home_missing_verified_starter");
 assert.equal(archiveGate({...result,starterEvidence:[evidence("DAL",9),evidence("MIN",2)]},now),"away_missing_verified_starter");
 assert.equal(archiveGate({...result,sha256:"bad"},now),"invalid_v2_capture");
 assert.equal(archiveGate(result,"2026-11-27T19:16:00Z"),"outside_archive_window");
});
