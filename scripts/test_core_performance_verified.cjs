"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync("core-performance.js","utf8");
new vm.Script(source);
assert.match(source,/loadVerified\(panel,controller\.signal\)/);
assert.match(source,/async function loadVerified\(panel,signal\)/);
assert.match(source,/headers:\{apikey:APIKEY\},signal/);
assert.match(source,/setTimeout\(\(\)=>controller\.abort\(\),9000\)/);
assert.match(source,/await Promise\.all\(\[verified,historical\]\)/);
assert.match(source,/BangerVerifiedAccuracyCalculate/);
assert.match(source,/data-core-verified/);
assert.match(source,/CORE 4\.2/);
assert.doesNotMatch(source,/__core42Pending\?\?/);
const {calculate}=require("./core43_verified_dashboard.js");
const schedules=[{game_id:1,kickoff_at:"2026-11-09T20:00:00Z",away_team:"DAL",home_team:"UTA"}];
const archives=[{game_id:1,status:"final",actual_away:3,actual_home:2,away_team:"DAL",home_team:"UTA",core42_predicted_at:"2026-11-09T19:00:00Z",core42_away:3.1,core42_home:2.2}];
assert.equal(calculate(archives,schedules).core42.games,1);
console.log("CORE performance integration tests passed");

async function verifyCompleteArchivePaging(){
 const shared=fs.readFileSync("analyst-shared.js","utf8");
 const rows=Array.from({length:1101},(_,i)=>({game_id:i+1}));
 const requests=[];
 let changed=false;
 const fetch=async(endpoint,{headers})=>{
  const query=new URL(endpoint).searchParams;
  assert.equal(query.get('order'),'game_id.asc');
  assert.equal(headers.Prefer,'count=exact');
  const start=Number(query.get('offset'));
  const page=rows.slice(start,start+500);
  requests.push(start);
  return new Response(JSON.stringify(page),{headers:{
   'Content-Range':start+'-'+(start+page.length-1)+'/'+(rows.length+(changed&&start>0?1:0))
  }});
 };
 const context=vm.createContext({URL,fetch});
 vm.runInContext(shared,context);
 const endpoint='https://example.test/nhl_prediction_archive?select=game_id';
 const options={sortKeys:['game_id']};
 assert.equal((await context.bangerFetchCompleteArchive(endpoint,options)).length,1101);
 assert.deepEqual(requests,[0,500,1000]);
 changed=true;
 await assert.rejects(context.bangerFetchCompleteArchive(endpoint,options),/archive_changed_during_pagination/);
 console.log('CORE archive pagination tests passed');
}
verifyCompleteArchivePaging().catch(error=>{console.error(error);process.exitCode=1;});
