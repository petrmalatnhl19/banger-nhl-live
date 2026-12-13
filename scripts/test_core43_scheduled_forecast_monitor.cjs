"use strict";
const assert=require("node:assert/strict");
const {summarize,readAll}=require("./core43_scheduled_forecast_monitor.cjs");
const now="2026-11-09T12:00:00Z",kickoff_at="2026-11-10T12:00:00Z";
const s=(game_id)=>({game_id,kickoff_at,away_team:"DAL",home_team:"UTA"});
const p=(game_id)=>({game_id,away_team:"DAL",home_team:"UTA",
 core41_predicted_at:"2026-11-09T11:00:00Z",core41_away:3,core41_home:2,core41_factors:{ok:true}});
let r=summarize({now,schedules:[s(1),s(2)],predictions:[p(1)]});
assert.equal(r.futureGames,2);assert.equal(r.core41Valid,1);assert.equal(r.awaitingForecast,1);assert.equal(r.blocked,0);
r=summarize({now,schedules:[s(1)],predictions:[{...p(1),core41_predicted_at:kickoff_at}]});
assert.equal(r.blocked,1);assert.equal(r.core41Valid,0);
r=summarize({now,schedules:[s(1),{...s(1),home_team:"NYR"}],predictions:[p(1)]});
assert.equal(r.blocked,1);
r=summarize({now,schedules:[s(1)],predictions:[{...p(1),core41_away:null}]});
assert.equal(r.blocked,1);
console.log("CORE 4.3 scheduled monitor tests passed");

(async()=>{
 const source=Array.from({length:3491},(_,i)=>s(i+1));
 const offsets=[];
 const rows=await readAll("https://example.invalid","test","schedule","select=game_id","game_id.asc",async url=>{
 const q=new URL(url).searchParams;const offset=Number(q.get("offset"));offsets.push(offset);
 assert.equal(q.get("order"),"game_id.asc");assert.equal(q.get("limit"),"500");
 return {ok:true,json:async()=>source.slice(offset,offset+500)};
 });
 assert.equal(rows.length,3491);assert.deepEqual(rows,source);assert.equal(offsets.length,7);
 assert.equal(summarize({now,schedules:rows,predictions:[]}).futureGames,3491);
 await assert.rejects(readAll("https://example.invalid","test","schedule","select=game_id","game_id.asc",async()=>({ok:false,status:503})),/read_failed/);
 console.log("Pagination regression passed");
})().catch(e=>{console.error(e);process.exitCode=1;});
