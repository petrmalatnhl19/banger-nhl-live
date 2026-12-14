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
function fixture(at=now,rows,gameId="123"){
 const record={schema:"core43_shadow_capture_v1",serializationVersion:VERSION,gameId,awayTeam:"DAL",homeTeam:"MIN",kickoffAt:"2026-11-27T20:00:00Z",predictedAt:at,frozenAt:at,production:false,persistable:false,experimental:true,calibrated:false,frozenBeforeKickoff:true,goalies:{away:{goalieId:1},home:{goalieId:2}}};
 const evidence=(team,id)=>({game_id:gameId,team_code:team,goalie_id:id,evidence_status:"confirmed",source_published_at:at,verified_at:at});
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
test("confirmation clock boundaries, future reports and later goalie changes stay conservative",()=>{
 const rows=fixture().record.starterEvidence;
 const away=rows.find(e=>e.team_code==="DAL"),home=rows.find(e=>e.team_code==="MIN");
 const early="2026-11-27T18:59:59.999Z", late="2026-11-27T19:00:00.001Z";
 assert.equal(archiveGate(fixture(now,[{...away,source_published_at:early,verified_at:now},home]),now),null);
 assert.equal(archiveGate(fixture(now,[{...away,source_published_at:early,verified_at:late},home]),now),"away_missing_verified_starter");
 assert.equal(archiveGate(fixture(now,[{...away,source_published_at:late,verified_at:now},home]),now),"away_missing_verified_starter");
 assert.equal(archiveGate(fixture(now,[{...away,source_published_at:"2026-11-27T20:01:00Z",verified_at:"2026-11-27T20:02:00Z"},home]),now),"away_missing_verified_starter");
 assert.equal(archiveGate(fixture(now,[away,home,{...away,goalie_id:"9",source_published_at:early,verified_at:early}]),now),"away_conflicting_starter");
 // A genuinely later report must not rewrite a frozen prediction's evidence.
 const original=fixture(now,[away,home]);
 const later=fixture(now,[away,home,{...away,goalie_id:"9",source_published_at:late,verified_at:late}]);
 assert.equal(later.sha256,original.sha256);
});
test("writer blocks POST on invalid input and preserves hashed evidence on valid input",async()=>{
 let posts=0;
 const opts={url:"https://example.supabase.co",key:"test",enabled:true,now,fetchImpl:async(url,o)=>{posts++;const row=JSON.parse(o.body).archive_row;assert.equal(row.capture_sha256,hashRecord(row.payload));assert.equal(row.payload.starterEvidence.length,2);return {status:200,json:async()=>true};}};
 await assert.rejects(insertOnce({...opts,result:fixture(now,[])}),/missing_verified_starter/);
 assert.equal(posts,0);
 assert.equal((await insertOnce({...opts,result:fixture()})).inserted,true);
 assert.equal(posts,1);
});

test("diagnostics distinguish ready, eligible and archived",async()=>{
 const result=await run({key:"test",now,monitorImpl:async()=>({results:[{gameId:"123",ready:true},{gameId:"456",ready:true},{gameId:"789",ready:false,reason:"missing_baseline"}]}),inspectImpl:async({gameId})=>gameId==="123"?fixture():fixture(now,[],gameId)});
 assert.equal(result.ready,2);assert.equal(result.archiveEligible,1);assert.equal(result.archived,0);
 assert.equal(result.games[0].archiveBlockReason,null);assert.equal(result.games[1].archiveEligible,false);assert.equal(result.games[2].archiveBlockReason,"missing_baseline");assert.ok(result.games.every(g=>g.archived===false));
});

test("controlled monitor uses real writer only for explicitly enabled valid fresh V2",async()=>{
 for(const scenario of [
  {name:"default",expected:0},
  {name:"disabled",enabled:false,expected:0},
  {name:"nonboolean",enabled:"true",expected:0},
  {name:"missing evidence",enabled:true,capture:fixture(now,[]),expected:0},
  {name:"stale",enabled:true,time:"2026-11-27T19:01:01Z",expected:0},
  {name:"clock reversed",enabled:true,time:"2026-11-27T18:59:59Z",expected:0},
  {name:"wrong game",enabled:true,gameId:"999",expected:0},
  {name:"valid",enabled:true,expected:1},
  {name:"duplicate",enabled:true,status:409,expected:1}
 ]){
  let posts=0;
  const capture=scenario.capture||fixture();
  const result=await run({url:"https://example.supabase.co",key:"test",now,enabled:scenario.enabled,
   clock:()=>scenario.time||now,
   monitorImpl:async()=>({results:[{gameId:scenario.gameId||"123",ready:true}]}),
   inspectImpl:async()=>capture,
   fetchImpl:async(url,opts)=>{
    posts++;assert.equal(opts.method,"POST");assert.match(url,/\/rpc\/core43_v2_archive_insert$/);
    const row=JSON.parse(opts.body).archive_row;assert.equal(row.capture_sha256,hashRecord(row.payload));assert.equal(row.payload.serializationVersion,VERSION);
    return {status:200,json:async()=>scenario.status!==409};
   }});
  assert.equal(posts,scenario.expected,scenario.name);
  assert.equal(result.archived,scenario.expected&&scenario.status!==409?1:0,scenario.name);
  if(scenario.status===409)assert.equal(result.games[0].writeReason,"duplicate_capture");
 }
});
test("controlled monitor rechecks closing boundary immediately before write",async()=>{
 const at="2026-11-27T19:15:00Z";
 const result=await run({url:"https://example.supabase.co",key:"test",now:at,enabled:true,clock:()=>"2026-11-27T19:15:01Z",
 monitorImpl:async()=>({results:[{gameId:"123",ready:true}]}),inspectImpl:async()=>fixture(at),
 fetchImpl:async()=>{throw Error("unexpected POST");}});
 assert.equal(result.archiveEligible,1);assert.equal(result.archived,0);assert.equal(result.games[0].writeReason,"outside_archive_window");
});

test("scheduled V2 monitor covers each 30-minute gate with at least three nominal checks",()=>{
 const fs=require("node:fs"),path=require("node:path");
 const workflow=fs.readFileSync(path.join(__dirname,"../.github/workflows/core43-v2-automatic-dryrun.yml"),"utf8");
 const match=workflow.match(/cron: '([0-9,]+) \* \* \* \*'/);assert.ok(match);
 const minutes=match[1].split(",").map(Number);
 for(let start=0;start<60;start++){
  const count=Array.from({length:30},(_,i)=>(start+i)%60).filter(m=>minutes.includes(m)).length;
  assert.ok(count>=3,"window starting "+start);
 }
 assert.ok(minutes.every(m=>m%15!==0));
});

test("starter feed preserves fail-closed tests before import and informational audits after import",()=>{
 const fs=require("node:fs"),path=require("node:path");
 const workflow=fs.readFileSync(path.join(__dirname,"../.github/workflows/core43-starter-feed.yml"),"utf8");
 const steps=workflow.split(/^      - name: /m).slice(1);
 const find=name=>{const matches=steps.filter(s=>s.startsWith(name+"\n"));assert.equal(matches.length,1,name);return matches[0];};
 const refresh=find("Refresh native RotoWire data if external feed is absent");
 const tests=find("Test starter evidence provenance contract");
 const ingest=find("Import pregame confirmed starter evidence");
 const native=find("Audit native RotoWire evidence coverage");
 const history=find("Audit historical starter evidence provenance");
 assert.ok(steps.indexOf(refresh)<steps.indexOf(tests));
 assert.ok(steps.indexOf(tests)<steps.indexOf(ingest));
 for(const audit of [native,history]){
  assert.ok(steps.indexOf(ingest)<steps.indexOf(audit));
  assert.match(audit,/if: .*always\(\)/);
 }
 for(const step of [refresh,tests,ingest])assert.doesNotMatch(step,/continue-on-error:|^        if:/m);
 for(const module of ["source_provenance","legacy_evidence","rotowire_publisher_provenance","goalie_id_validation","schedule_pagination","conflicting_starters"])assert.ok(tests.includes("scripts.test_core43_"+module));
 for(const script of ["update_rosters","parse_rotowire_goalies","publish_rotowire_goalies"])assert.ok(refresh.includes("time python scripts/"+script+".py"));
 assert.ok(ingest.includes("time python scripts/ingest_core43_starter_feed.py"));
 assert.ok(native.includes("python scripts/audit_core43_rotowire_evidence.py"));
 assert.ok(history.includes("python scripts/audit_core43_legacy_evidence.py"));
 assert.doesNotMatch(workflow,/^  pull_request(?:_target)?:/m);
});

test("atomic archive RPC fails closed on unavailable guard or malformed response",async()=>{
 for(const response of [{status:404},{status:400},{status:500},{status:200,json:async()=>"true"}]){
  let calls=0;
  await assert.rejects(insertOnce({url:"https://example.supabase.co",key:"test",enabled:true,now,result:fixture(),fetchImpl:async(u,o)=>{calls++;assert.match(u,/rpc\/core43_v2_archive_insert$/);assert.equal(o.method,"POST");return response;}}),/atomic_archive_/);
  assert.equal(calls,1);
 }
});


test("mismatched capture identity is never ready or eligible even in read-only mode",async()=>{
 for(const enabled of [false,true]){
  let writes=0;
  const result=await run({key:"test",now,enabled,clock:()=>now,
   monitorImpl:async()=>({results:[{gameId:"999",awayTeam:"DAL",homeTeam:"MIN",ready:true}]}),
   inspectImpl:async()=>fixture(),
   writerImpl:async()=>{writes++;throw Error("unexpected writer");}});
  assert.equal(result.ready,0);
  assert.equal(result.archiveEligible,0);
  assert.equal(result.archived,0);
  assert.equal(result.games[0].reason,"capture_game_mismatch");
  assert.equal(result.games[0].archiveBlockReason,"capture_game_mismatch");
  assert.equal(writes,0);
 }
});

test("reports actual window coverage separately from readiness and eligibility",async()=>{
 const live={gameId:"123",awayTeam:"DAL",homeTeam:"MIN",kickoffAt:"2026-11-27T20:00:00Z",ready:true,goalieDiagnostics:{verifiedBoth:true}};
 const result=await run({key:"test",now,monitorImpl:async()=>({results:[
  live,
  {...live,gameId:"456",kickoffAt:"2026-11-27T19:45:00Z",ready:false,goalieDiagnostics:{verifiedBoth:false},reason:"missing_baseline"},
  {...live,gameId:"789",kickoffAt:"2026-11-27T20:16:00Z",ready:false}
 ]}),inspectImpl:async()=>fixture()});
 assert.equal(result.checkedInArchiveWindow,2);
 assert.equal(result.verifiedGoaliePairsInWindow,1);
 assert.equal(result.ready,1);
 assert.equal(result.archiveEligible,1);
 assert.deepEqual(result.games.map(game=>game.inArchiveWindow),[true,true,false]);
 assert.equal(result.archived,0);
});

test("rejects a valid capture from a different schedule before the writer",async()=>{
 const live={gameId:"123",awayTeam:"DAL",homeTeam:"MIN",kickoffAt:"2026-11-27T20:05:00Z",ready:true};
 const result=await run({key:"test",now,enabled:true,monitorImpl:async()=>({results:[live]}),
  inspectImpl:async()=>fixture(),writerImpl:async()=>{throw Error("unexpected writer call");}});
 assert.equal(result.checkedInArchiveWindow,1);
 assert.equal(result.archiveEligible,0);
 assert.equal(result.games[0].reason,"capture_schedule_mismatch");
});


test("V2 diagnostic retains independent baseline and goalie blockers without a capture",async()=>{
 const readinessSummary={experimentalReady:false,verifiedStarters:false,missing:["core42_baseline","away_verified_starter_evidence","home_verified_starter_evidence"],captureReason:"missing_valid_core42_baseline",archived:false};
 let captures=0,writes=0;
 const result=await run({key:"test",now,monitorImpl:async()=>({results:[{gameId:"123",awayTeam:"DAL",homeTeam:"MIN",kickoffAt:"2026-11-27T20:00:00Z",ready:false,baselineReady:false,goalieDiagnostics:{verifiedBoth:false},readinessSummary,reason:"missing_valid_core42_baseline"},{gameId:"456",ready:false}]}),inspectImpl:async()=>{captures++;throw Error("unexpected capture")},writerImpl:async()=>{writes++;throw Error("unexpected write")}});
 assert.equal(result.games[0].baselineReady,false);assert.equal(result.games[0].verifiedGoaliePair,false);assert.deepEqual(result.games[0].readinessSummary,readinessSummary);assert.equal(result.games[0].inArchiveWindow,true);assert.equal(result.games[0].archiveEligible,false);
 assert.equal(result.games[1].baselineReady,null);assert.equal(result.games[1].readinessSummary,null);assert.equal(captures,0);assert.equal(writes,0);assert.equal(result.archived,0);
});
