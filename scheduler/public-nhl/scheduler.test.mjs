import test from 'node:test';
import assert from 'node:assert/strict';
import {REPO,JOBS,IMPORTS,ACTIVE,decide,age} from './policy.mjs';
import worker,{API,shadowTick,observe,createReader,publishedSnapshots,metadataPath,observationReason} from './worker.mjs';
import {metadataFixture} from './metadata-fixture.mjs';
import {dispatchRequest,pilotDispatch} from './dispatch-pilot.mjs';

const NOW=Date.parse('2026-12-09T15:00:00Z'),MIN=60000,MAIN='a'.repeat(40),HEAD='b'.repeat(40);
const stamp=m=>new Date(NOW-m*MIN).toISOString();
const obs=()=>({main:MAIN,complete:true,active:Object.fromEntries(Object.keys(JOBS).map(k=>[k,false])),
  latest:Object.fromEntries(Object.keys(JOBS).map(k=>[k,null])),
  snapshots:{basic:stamp(35),season:stamp(10),historical:stamp(20)},prs:[]});
const pr=(key='basic',number=540,head=HEAD,base=MAIN)=>({number,state:'open',draft:false,mergeable:true,title:JOBS[key].title,
  head:{ref:JOBS[key].branch,sha:head,repo:{full_name:REPO}},base:{ref:'main',sha:base}});
const evidence=(p,timestamp=stamp(5),comparison={status:'ahead',behind_by:0})=>({number:p.number,head:p.head.sha,comparison,timestamp,
  checks:['frontend-smoke','browser-smoke'].map(name=>({name,status:'completed',conclusion:'success',app:{slug:'github-actions'}}))});
const ready=()=>{const p=pr();return {...obs(),prs:[p],candidates:[evidence(p)]}};
const run=m=>({id:42,status:'completed',conclusion:'success',created_at:stamp(m)});
test('due basic snapshot',()=>assert.equal(decide(obs(),NOW).action,'basic'));
test('current data no dispatch',()=>assert.equal(decide({...obs(),snapshots:{basic:stamp(2),season:stamp(2),historical:stamp(2)}},NOW).action,null));
test('dispatch the collector whose target deadline was missed first',()=>{
  const o=obs();
  o.snapshots={basic:stamp(30),season:stamp(180),historical:stamp(599)};
  assert.deepEqual(decide(o,NOW),{action:'historical',reason:'snapshot_due'});
  o.latest.basic=run(8);
  o.latest.historical=run(4);
  assert.deepEqual(decide(o,NOW),{action:'season',reason:'snapshot_due'});
});
test('a slower collector cannot consume two slots while basic remains eligible',()=>{
  const o=obs();
  o.snapshots={basic:stamp(60),season:stamp(180),historical:stamp(599)};
  o.latest.basic=run(60);
  o.latest.season=run(30);
  assert.deepEqual(decide(o,NOW),{action:'basic',reason:'snapshot_due'});
});
test('recent execution cools down even with old data',()=>{const o=obs();o.latest.basic=run(4);assert.equal(decide(o,NOW).action,null)});
test('active job blocks all public data dispatches',()=>{const o=obs();o.active.season=true;assert.equal(decide(o,NOW).reason,'workflow_active')});
test('unknown activity and incomplete observation block',()=>{let o=obs();delete o.active.review;assert.equal(decide(o,NOW).action,null);assert.equal(decide({...obs(),complete:false},NOW).action,null)});
test('bad timestamps block',()=>{const o=obs();o.snapshots.historical='not a date';assert.equal(decide(o,NOW).action,null);assert.equal(age(stamp(-10),NOW),null)});
test('only one current, CI green data PR can trigger review',()=>assert.equal(decide(ready(),NOW).action,'review'));
test('duplicate public PR identity blocks',()=>{const o=ready();o.prs.push(pr());assert.equal(decide(o,NOW).reason,'unexpected_pull_request')});
test('foreign repo blocks and verified stale ancestry permits only regeneration',()=>{const o=ready();o.prs[0].head.repo.full_name='other/repo';assert.equal(decide(o,NOW).action,null);const p=ready();p.candidates[0].comparison={status:'diverged',behind_by:1};assert.equal(decide(p,NOW).action,'basic')});
test('missing, failed or pending checks block',()=>{for(const status of ['in_progress','completed']){const o=ready();o.candidates[0].checks[0].status=status;o.candidates[0].checks[0].conclusion='failure';assert.equal(decide(o,NOW).action,null)}const o=ready();o.candidates[0].checks.pop();assert.equal(decide(o,NOW).action,null)});
test('stale candidate regenerates only after cooldown; review cooldown remains',()=>{const p=ready();p.candidates[0].timestamp=stamp(31);assert.equal(decide(p,NOW).action,'basic');p.latest.basic=run(3);assert.equal(decide(p,NOW).action,null);const o=ready();o.latest.review=run(3);assert.equal(decide(o,NOW).action,null)});
test('a stale season candidate in cooldown leaves slots for due collectors without candidates',()=>{
  const o=obs(),p=pr('season',590,HEAD,'d'.repeat(40));
  o.prs=[p];
  o.candidates=[evidence(p,stamp(73),{status:'diverged',behind_by:35})];
  o.snapshots={basic:stamp(103),season:stamp(223),historical:stamp(283)};
  o.latest.season=run(29);
  assert.deepEqual(decide(o,NOW),{action:'basic',reason:'snapshot_due'});
  o.latest.basic=run(6);
  assert.equal(decide(o,NOW).reason,'candidate_refresh_cooldown');
  o.snapshots.historical=stamp(361);
  assert.deepEqual(decide(o,NOW),{action:'historical',reason:'snapshot_due'});
  o.latest.season=run(30);
  assert.deepEqual(decide(o,NOW),{action:'season',reason:'candidate_behind_main',pr:590,head:HEAD});
});
test('historical recovery does not wait six hours after a candidate loses ancestry',()=>{
  const o=obs(),p=pr('historical',591,HEAD,'d'.repeat(40));
  o.prs=[p];
  o.candidates=[evidence(p,stamp(31),{status:'diverged',behind_by:1})];
  o.snapshots={basic:stamp(1),season:stamp(1),historical:stamp(359)};
  o.latest.historical=run(31);
  assert.equal(decide(o,NOW).action,null);
  o.snapshots.historical=stamp(361);
  assert.deepEqual(decide(o,NOW),{action:'historical',reason:'candidate_behind_main',pr:591,head:HEAD});
  o.prs=[];o.candidates=[];
  assert.equal(decide(o,NOW).action,null);
});
test('identified candidate CI issues quarantine only its collector',()=>{
  for(const variant of ['pending','missing-required','unknown-mergeability','current-failed']){
    const o=obs(),p=pr('season');
    const entry=evidence(p,stamp(5),{status:'diverged',behind_by:2});
    o.prs=[p];
    o.candidates=[entry];
    o.snapshots.season=stamp(145);
    o.latest.season=run(73);
    if(variant==='pending')entry.checks[0].status='in_progress';
    if(variant==='missing-required')entry.checks.pop();
    if(variant==='unknown-mergeability')p.mergeable=null;
    if(variant==='current-failed'){
      entry.comparison={status:'ahead',behind_by:0};
      entry.checks[0].conclusion='failure';
    }
    assert.deepEqual(decide(o,NOW),{action:'basic',reason:'snapshot_due'},variant);
    o.latest.basic=run(1);
    assert.deepEqual(decide(o,NOW),{action:null,reason:'ci_not_ready'},variant);
  }
});
test('dispatcher only permits four named workflows and main',()=>{for(const [key,job] of Object.entries(JOBS)){const d=dispatchRequest(key);assert.equal(d.url,API+'/actions/workflows/'+job.file+'/dispatches');assert.deepEqual(d.body,{ref:'main',inputs:{[job.input]:true}})}assert.throws(()=>dispatchRequest('core43-starter-feed.yml'));assert.throws(()=>dispatchRequest('constructor'))});
function mockGitHub({failPath=null,changeMain=false,activeStatus=null,activeKey=null,incompleteProbe=false,incompleteExact=false}={}){
  const calls=[];let mainReads=0;
  const fixture=metadataFixture(obs().snapshots);
  const fetcher=async(url,init)=>{
    assert.equal(init.method,'GET');assert.equal(init.redirect,'manual');assert.ok(url.startsWith(API+'/'));
    calls.push(url);const path=url.slice(API.length);
    let data;
    if(path===failPath)return {ok:false,status:429};
    if(path==='/branches/main')data={commit:{sha:changeMain&&++mainReads>1?HEAD:MAIN}};
    else if(path.startsWith('/actions/runs?')){
      const status=new URL(url).searchParams.get('status');
      data=incompleteProbe?{total_count:1,workflow_runs:[]}:
        status===activeStatus?{total_count:1,workflow_runs:[{id:99}]}:{total_count:0,workflow_runs:[]};
    }
    else if(path.startsWith('/actions/workflows/')){
      const active=activeKey&&path.includes(JOBS[activeKey].file+'/runs?')&&activeStatus&&path.endsWith('status='+activeStatus);
      data=incompleteExact&&path.includes('&status=')?{total_count:1,workflow_runs:[]}:active?{total_count:1,workflow_runs:[{id:99}]}:{total_count:0,workflow_runs:[]};
    }
    else if(path==='/contents/data?ref='+MAIN)data=fixture.directory;
    else if(path.startsWith('/contents/')){assert.ok(path.endsWith(MAIN));const name=path.slice('/contents/'.length).split('?')[0];data=fixture.payloads[name];assert.ok(data)}
    else if(path.startsWith('/pulls?'))data=[];
    else throw new Error('unexpected path '+path);
    return {ok:true,status:200,json:async()=>data};
  };return {fetcher,calls};
}
test('shadow uses only GET and checks active states for every workflow',async()=>{
  const {fetcher,calls}=mockGitHub();const logs=[];
  const result=await shadowTick({MODE:'shadow',GITHUB_READ_TOKEN:'test-only'},NOW,{fetcher,now:NOW,log:x=>logs.push(JSON.parse(x))});
  assert.equal(result.action,'basic');assert.equal(logs[0].dispatched,false);
  for(const status of ACTIVE)assert.ok(calls.some(x=>x.includes('/actions/runs?')&&x.endsWith('status='+status)));
  assert.equal(calls.filter(x=>x.includes('/actions/workflows/')&&x.includes('&status=')).length,0);
  assert.equal(calls.length,16);assert.equal(calls.filter(x=>IMPORTS.some(k=>x.includes('/contents/'+JOBS[k].path+'?'))).length,0);assert.deepEqual(logs[0].metadataSources,{basic:'metadata',season:'metadata',historical:'metadata'});assert.equal(worker.fetch().status,404);
});
test('missing token, unsupported mode and delayed tick reject',async()=>{
  await assert.rejects(shadowTick({MODE:'shadow'},NOW,{now:NOW}),/missing_read_token/);
  await assert.rejects(shadowTick({MODE:'controlled'},NOW,{now:NOW}),/unsupported_mode/);
  await assert.rejects(shadowTick({MODE:'shadow'},NOW-11*MIN,{now:NOW}),/invalid_or_delayed_tick/);
});
test('disabled mode has zero network calls',async()=>assert.equal((await shadowTick({MODE:'disabled'},NOW,{fetcher:()=>{throw Error('network')},now:NOW})).reason,'disabled'));
test('controlled cooldown ignores scheduled run records but respects dispatch history',async()=>{
  const {fetcher}=mockGitHub();
  const observation=({recentDispatch=false,wrongEvent=false}={})=>observe(createReader('test-only',async(url,init)=>{
    const request=new URL(url);
    if(request.pathname.endsWith('/'+JOBS.basic.file+'/runs')&&!request.searchParams.has('status')){
      const filtered=request.searchParams.get('event')==='workflow_dispatch';
      const runs=filtered&&!recentDispatch&&!wrongEvent?[]:[{
        ...run(3),head_branch:'main',event:filtered&&!wrongEvent?'workflow_dispatch':'schedule',
        conclusion:filtered&&!wrongEvent?'success':'skipped',
      }];
      return Response.json({total_count:runs.length,workflow_runs:runs});
    }
    return fetcher(url,init);
  }),{dispatchHistoryOnly:true});
  assert.equal(decide(await observation(),NOW).action,'basic');
  assert.equal(decide(await observation({recentDispatch:true}),NOW).reason,'current_or_cooldown');
  await assert.rejects(observation({wrongEvent:true}),/invalid_github_response:workflow_history/);
  const active=mockGitHub({activeStatus:'in_progress',activeKey:'basic'});
  const observed=await observe(createReader('test-only',active.fetcher),{dispatchHistoryOnly:true});
  assert.equal(decide(observed,NOW).reason,'workflow_active');
});
test('API failure or changed main prevents a decision',async()=>{
  await assert.rejects(observe(createReader('test-only',mockGitHub({failPath:'/branches/main'}).fetcher)),/github_http_429/);
  await assert.rejects(observe(createReader('test-only',mockGitHub({changeMain:true}).fetcher)),/invalid_github_response/);
});
function pilot(overrides={}){
  const calls=[],records=[];let reserved=false;
  const args={plan:{action:'basic'},main:MAIN,observedAt:NOW,now:NOW,
    authorization:{mode:'controlled',enabled:true,nativeSchedulesDisabled:true,approved:true},
    reserve:async()=>{if(reserved)return false;reserved=true;calls.push('reserved');return true;},
    send:async(req)=>{calls.push(req);return {status:200,json:async()=>({workflow_run_id:123})}},
    record:async(row)=>records.push(row),...overrides};return {args,calls,records};
}
test('pilot disabled cannot reserve or dispatch',async()=>{const p=pilot({authorization:{mode:'shadow'}});assert.equal((await pilotDispatch(p.args)).status,'blocked');assert.deepEqual(p.calls,[])});
test('pilot persists reservation before POST; duplicate reservation blocks',async()=>{const p=pilot();assert.deepEqual(await pilotDispatch(p.args),{status:'acknowledged',runId:123});assert.equal(p.calls[0],'reserved');assert.equal(p.records[0].runId,123);assert.equal((await pilotDispatch(p.args)).reason,'unresolved_reservation');assert.equal(p.calls.length,2)});
test('ambiguous receipt and transport error never trigger retry',async()=>{for(const send of [async()=>({status:204}),async()=>{throw Error('timeout')}]){const p=pilot({send});assert.equal((await pilotDispatch(p.args)).status,'uncertain');assert.equal((await pilotDispatch(p.args)).reason,'unresolved_reservation');assert.equal(p.records.length,0)}});
test('stale pilot plan cannot dispatch',async()=>{const p=pilot({observedAt:NOW-2*MIN});assert.equal((await pilotDispatch(p.args)).status,'blocked');assert.equal(p.calls.length,0)});

test('nonzero repository activity uses exact target checks and avoids large data reads when active',async()=>{
  for(const status of ACTIVE){
    const f=mockGitHub({activeStatus:status,activeKey:'historical'});
    const o=await observe(createReader('test-only',f.fetcher));
    assert.equal(decide(o,NOW).reason,'workflow_active');
    assert.equal(o.active.historical,true);
    for(const job of Object.values(JOBS))assert.ok(f.calls.some(x=>x.includes(job.file+'/runs')&&x.endsWith('status='+status)));
    assert.equal(f.calls.filter(x=>x.includes('/contents/')).length,0);
    assert.equal(f.calls.length,11);
  }
});
test('unrelated repository activity does not block public data after exact empty target checks',async()=>{
  const f=mockGitHub({activeStatus:'in_progress'});
  const o=await observe(createReader('test-only',f.fetcher));
  assert.equal(decide(o,NOW).action,'basic');
  assert.equal(f.calls.length,20);
});
test('incomplete repository-wide probe uses all exact workflow queries',async()=>{
  const f=mockGitHub({incompleteProbe:true});
  const result=await observe(createReader('test-only',f.fetcher));
  assert.deepEqual(result.fallbackStatuses,ACTIVE);
  assert.equal(decide(result,NOW).action,'basic');
  assert.equal(f.calls.filter(x=>x.includes('/actions/workflows/')&&x.includes('&status=')).length,20);
  assert.equal(f.calls.length,36);
});
test('incomplete aggregate and exact activity evidence fails closed with safe stage',async()=>{
  const f=mockGitHub({incompleteProbe:true,incompleteExact:true});
  await assert.rejects(observe(createReader('test-only',f.fetcher)),/invalid_github_response:workflow_activity/);
  assert.equal(f.calls.filter(x=>x.includes('/contents/')).length,0);
});
test('stage diagnostics never reproduce arbitrary error content',()=>{
  assert.equal(observationReason(new Error('invalid_github_response:workflow_activity')),'invalid_github_response:workflow_activity');
  assert.equal(observationReason(new Error('invalid_github_response:arbitrary private payload')),null);
  assert.equal(observationReason(new Error('github_http_403')),'github_http_403');
});
test('pinned public check endpoint alone omits fine-grained PAT; errors fail closed',async()=>{
  const calls=[];
  const read=createReader('test-only',async(url,init)=>{calls.push({url,headers:init.headers});return {ok:true,json:async()=>({})}});
  await read('/commits/'+HEAD+'/check-runs?per_page=100');
  await read('/branches/main');
  assert.equal(calls[0].headers.Authorization,undefined);
  assert.equal(calls[1].headers.Authorization,'Bearer test-only');
  const denied=createReader('test-only',async()=>({ok:false,status:403}));
  await assert.rejects(denied('/commits/'+HEAD+'/check-runs?per_page=100'),/github_http_403/);
});

test('published metadata is accepted only for matching pinned file identity',async()=>{
  for(const variant of ['missing','mismatch','invalid_date','wrong_path','oversize','duplicate','truncated']){
    const f=metadataFixture(obs().snapshots), calls=[];
    const src=JOBS.basic.path,meta=metadataPath(src);
    const entry=f.directory.find(x=>x.path===meta);
    if(variant==='missing')f.directory=f.directory.filter(x=>x.path!==meta);
    if(variant==='mismatch')f.payloads[meta].blobSha='f'.repeat(40);
    if(variant==='invalid_date')f.payloads[meta].timestamp='2026-12-09';
    if(variant==='wrong_path')f.payloads[meta].path=JOBS.season.path;
    if(variant==='oversize')entry.size=513;
    if(variant==='duplicate')f.directory.push({...entry});
    if(variant==='truncated')while(f.directory.length<1000)f.directory.push({path:'other/'+f.directory.length});
    const result=await publishedSnapshots(async path=>{
      calls.push(path);assert.ok(path.endsWith(MAIN));
      return path==='/contents/data?ref='+MAIN?f.directory:f.payloads[path.slice('/contents/'.length).split('?')[0]];
    },MAIN);
    assert.equal(result.sources.basic,'full',variant);
    assert.deepEqual(result.snapshots,obs().snapshots,variant);
    assert.ok(calls.includes('/contents/'+src+'?ref='+MAIN),variant);
  }
});
test('metadata API failure does not silently bypass permission or rate-limit failure',async()=>{
  const f=metadataFixture(obs().snapshots);
  await assert.rejects(publishedSnapshots(async path=>{
    if(path==='/contents/data?ref='+MAIN)return f.directory;
    throw Error('github_http_429');
  },MAIN),/github_http_429/);
});

test('with stale candidates refresh the most overdue eligible category',()=>{
  const o=ready(),p=pr('season',541,'c'.repeat(40),'d'.repeat(40));
  o.prs[0].base.sha='d'.repeat(40);
  o.prs.push(p);o.candidates[0].comparison={status:'diverged',behind_by:1};
  o.candidates.push(evidence(p,stamp(180),{status:'diverged',behind_by:1}));
  o.snapshots={basic:stamp(960),season:stamp(1080),historical:stamp(1080)};
  assert.deepEqual(decide(o,NOW),{action:'season',reason:'candidate_behind_main',pr:541,head:p.head.sha});
  o.latest.season=run(4);
  assert.equal(decide(o,NOW).action,'basic');
  o.latest.basic=run(4);
  assert.equal(decide(o,NOW).action,'historical');
  o.latest.historical=run(4);
  assert.equal(decide(o,NOW).action,null);
});
test('a current green candidate can be reviewed despite another stale branch',()=>{
  const o=ready(),p=pr('season',541,'c'.repeat(40),'d'.repeat(40));
  o.prs.push(p);o.candidates.push(evidence(p,stamp(180),{status:'diverged',behind_by:1}));
  o.snapshots.season=stamp(1080);
  assert.equal(decide(o,NOW).action,'review');assert.equal(decide(o,NOW).pr,540);
});
test('global evidence failures block; pending CI isolates its own candidate',()=>{
  for(const variant of ['unknown','missing','foreign','pending','missing-required','changed-head']){
    const o=ready(),p=pr('season',541,'c'.repeat(40),'d'.repeat(40));
    o.prs.push(p);o.candidates[0].comparison={status:'diverged',behind_by:1};
    o.candidates.push(evidence(p,stamp(180),{status:'diverged',behind_by:1}));
    o.snapshots.season=stamp(1080);
    if(variant==='unknown')o.candidates[1].comparison=null;
    if(variant==='missing')o.candidates.pop();
    if(variant==='foreign')p.head.repo.full_name='foreign/repo';
    if(variant==='pending')o.candidates[1].checks[0].status='in_progress';
    if(variant==='missing-required'){o.candidates[0].checks.pop();o.candidates[1].checks.pop();}
    if(variant==='changed-head')o.candidates[1].head='e'.repeat(40);
    assert.equal(decide(o,NOW).action,variant==='pending'?'basic':null,variant);
  }
});
test('bounded observer reads every exact candidate and remains within worst-case request budget',async()=>{
  const f=mockGitHub({incompleteProbe:true});
  const prs=IMPORTS.map((key,i)=>pr(key,540+i,(i+2).toString(16).repeat(40)));
  const calls=[];
  const fetcher=async(url,init)=>{
    calls.push(url);assert.equal(init.method,'GET');
    const path=url.slice(API.length);
    let data;
    if(path.startsWith('/pulls?'))data=prs;
    else if(/^\/pulls\/\d+$/.test(path))data=prs.find(p=>p.number===Number(path.split('/').pop()));
    else if(path.startsWith('/compare/'))data={status:'ahead',behind_by:0};
    else if(path.includes('/check-runs?'))data={total_count:2,check_runs:evidence(prs[0]).checks};
    else if(path.startsWith('/contents/')&&!path.endsWith(MAIN)){
      const p=prs.find(p=>path.endsWith(p.head.sha));
      const key=IMPORTS.find(k=>JOBS[k].branch===p?.head.ref);
      assert.ok(key);data={[JOBS[key].field]:stamp(5)};
    }else return f.fetcher(url,init);
    return {ok:true,status:200,json:async()=>structuredClone(data)};
  };
  const o=await observe(createReader('test-only',fetcher));
  assert.equal(o.candidates.length,3);assert.equal(calls.length,48);
  assert.equal(decide(o,NOW).action,'review');assert.equal(decide(o,NOW).pr,540);
});

test('HTTP diagnostics distinguish public check limits from authenticated denial without leaking headers',async()=>{
  for(const [path,status,headers,expected] of [
    ['/commits/'+HEAD+'/check-runs?per_page=100',403,{'x-ratelimit-remaining':'0'},'github_http_403:public_checks:primary_rate_limit'],
    ['/branches/main',403,{'x-ratelimit-remaining':'42'},'github_http_403:branch:forbidden_unspecified'],
    ['/actions/runs?branch=main',403,{'retry-after':'60'},'github_http_403:actions:retry_after'],
    ['/contents/data?ref='+MAIN,429,{},'github_http_429:contents:rate_limit_unspecified'],
    ['/pulls/540',403,{'retry-after':'private payload'},'github_http_403:pulls:forbidden_unspecified']
  ]){
    let calls=0;
    const read=createReader('secret-test-token',async()=>{
      calls++;
      return {ok:false,status,headers:new Headers(headers),json:async()=>{throw Error('must not inspect response body')}};
    });
    await assert.rejects(read(path),err=>err.message===expected&&observationReason(err)===expected);
    assert.equal(calls,1);
  }
  assert.equal(observationReason(new Error('github_http_403:public_checks:secret-test-token')),null);
});

test('dedicated CI credential is sent only to exact pinned checks; denial is never retried anonymously',async()=>{
  const calls=[];
  const read=createReader('normal-read',async(url,init)=>{
    calls.push({url,auth:init.headers.Authorization,method:init.method,redirect:init.redirect});
    return url.includes('/check-runs')?{ok:false,status:403,headers:new Headers({'x-ratelimit-remaining':'0'})}:{ok:true,json:async()=>({})};
  },'public-checks-only');
  await read('/branches/main');
  await assert.rejects(read('/commits/'+HEAD+'/check-runs?per_page=100'),/github_http_403:public_checks:primary_rate_limit/);
  assert.deepEqual(calls.map(c=>c.auth),['Bearer normal-read','Bearer public-checks-only']);
  assert.ok(calls.every(c=>c.method==='GET'&&c.redirect==='manual'));
});
