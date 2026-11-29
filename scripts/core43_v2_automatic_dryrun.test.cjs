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

const {archiveGate,bindStarterEvidence}=require("./core43_archive_safety_gate.cjs");
const {insertOnce}=require("./core43_append_only_capture_writer.cjs");
function fixture(at=now,rows){
 const record={schema:"core43_shadow_capture_v1",serializationVersion:VERSION,gameId:"123",awayTeam:"DAL",homeTeam:"MIN",kickoffAt:"2026-11-27T20:00:00Z",predictedAt:at,frozenAt:at,production:false,persistable:false,experimental:true,calibrated:false,frozenBeforeKickoff:true,goalies:{away:{goalieId:1},home:{goalieId:2}}};
 const evidence=(team,id)=>({game_id:"123",team_code:team,goalie_id:id,evidence_status:"confirmed",source_published_at:at,verified_at:at});
 return bindStarterEvidence({captured:true,record,sha256:hashRecord(record),provenance:{gsaxArchiveId:"a",baselineModel:"core42"}},rows??[evidence("DAL",1),evidence("MIN",2)]);
}
test("inclusive boundaries and outside window",()=>{
 for(const [at,expected] of [["18:45:00",null],["19:15:00",null],["18:44:59","outside_archive_window"],["19:15:01","outside_archive_window"]]){
 const t="2026-11-27T"+at+"Z";assert.equal(archiveGate(fixture(t),t),expected);
 }
});
test("missing, late, conflicting and tampered evidence",()=>{
 const good=fixture(),rows=good.record.starterEvidence;
 assert.equal(archiveGate(good,now),null);
 assert.equal(archiveGate(fixture(now,rows.slice(0,1)),now),"home_missing_verified_starter");
 assert.equal(archiveGate(fixture(now,rows.map(e=>({...e,verified_at:"2026-11-27T19:00:01Z"}))),now),"away_missing_verified_starter");
 assert.equal(archiveGate(fixture(now,[...rows,{...rows[0],goalie_id:"9"}]),now),"away_conflicting_starter");
 assert.equal(archiveGate({...good,record:{...good.record,starterEvidence:[]}},now),"invalid_v2_capture");
});
test("writer blocks POST on invalid input and preserves hashed evidence on valid input",async()=>{
 let posts=0;
 const opts={url:"https://example.supabase.co",key:"test",enabled:true,now,fetchImpl:async(url,o)=>{posts++;const row=JSON.parse(o.body);assert.equal(row.capture_sha256,hashRecord(row.payload));assert.equal(row.payload.starterEvidence.length,2);return {status:201};}};
 await assert.rejects(insertOnce({...opts,result:fixture(now,[])}),/missing_verified_starter/);
 assert.equal(posts,0);
 assert.equal((await insertOnce({...opts,result:fixture()})).inserted,true);
 assert.equal(posts,1);
});

test("diagnostics distinguish ready, eligible and archived",async()=>{
 const result=await run({key:"test",now,monitorImpl:async()=>({results:[{gameId:"123",ready:true},{gameId:"456",ready:true},{gameId:"789",ready:false,reason:"missing_baseline"}]}),inspectImpl:async({gameId})=>gameId==="123"?fixture():fixture(now,[])});
 assert.equal(result.ready,2);assert.equal(result.archiveEligible,1);assert.equal(result.archived,0);
 assert.equal(result.games[0].archiveBlockReason,null);assert.equal(result.games[1].archiveEligible,false);assert.equal(result.games[2].archiveBlockReason,"missing_baseline");assert.ok(result.games.every(g=>g.archived===false));
});
