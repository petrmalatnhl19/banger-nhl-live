import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readStarterHistory} from './github-history.mjs';
const now=86401000,sinceMs=1000,config={token:'fixture',now,sinceMs};
const full_name='petrmalatnhl19/banger-nhl-live';
const row=(id,status='completed')=>({id,status,created_at:new Date(2000).toISOString(),head_branch:'main',repository:{full_name},head_repository:{full_name},event:'schedule',path:'.github/workflows/core43-starter-feed.yml'});
test('reads two complete pages and detects active run',async()=>{
 const r=await readStarterHistory(async(url,options)=>{
  assert.equal(options.method,'GET');assert.equal(options.redirect,'manual');
  const page=new URL(url).searchParams.get('page');
  return Response.json({total_count:101,workflow_runs:page==='1'?Array.from({length:100},(_,i)=>row(i+1)):[row(101,'queued')]});
 },config);
 assert.equal(r.history_complete,true);assert.equal(r.active_or_queued,true);assert.equal(r.runs.length,101);
});
test('partial and duplicate history cannot authorize action',async()=>{
 for(const data of [{total_count:2,workflow_runs:[row(1)]},{total_count:2,workflow_runs:[row(1),row(1)]}]){
  const r=await readStarterHistory(async()=>Response.json(data),config);
  assert.equal(r.history_complete,false);assert.equal(r.active_or_queued,null);
 }
});
test('rate limit and bad identity fail closed',async()=>{
 const r=await readStarterHistory(async()=>new Response(null,{status:429}),config);
 assert.equal(r.github_rate_limited,true);
 assert.equal((await readStarterHistory(async()=>Response.json({total_count:1,workflow_runs:[{...row(1),head_branch:'other'}]}),config)).history_complete,false);
});

import {inspectActiveStarterRuns} from './github-history.mjs';
test('old active runs are not excluded by time filter',async()=>{
 const r=await inspectActiveStarterRuns(async(url)=>{
  const params=new URL(url).searchParams;
  assert.equal(params.has('created'),false);
  const status=params.get('status');
  return Response.json({total_count:status==='in_progress'?1:0,workflow_runs:status==='in_progress'?[row(1,status)]:[]});
 },config);
 assert.equal(r.active_or_queued,true);
});
test('all statuses must be available to establish empty queue',async()=>{
 let calls=0;
 const r=await inspectActiveStarterRuns(async()=>{calls++;return Response.json({total_count:0,workflow_runs:[]});},config);
 assert.equal(calls,5);assert.equal(r.active_or_queued,false);
 assert.equal((await inspectActiveStarterRuns(async()=>new Response(null,{status:429}),config)).active_or_queued,null);
});
