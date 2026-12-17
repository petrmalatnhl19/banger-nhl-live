// Real local workerd integration. Existing pinned Miniflare dependency; no production network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {REPO,JOBS} from './policy.mjs';
import {metadataFixture} from './metadata-fixture.mjs';
import {metadataPath} from './worker.mjs';
import {observeLineupFreshness} from './lineup-freshness.mjs';
import {lineupRefreshTick} from './lineup-refresh.mjs';

const root=dirname(fileURLToPath(import.meta.url));
const require=createRequire(new URL('../../failover/core43/package.json',import.meta.url));
const {Miniflare}=require('miniflare');
const MAIN='a'.repeat(40),MIN=60_000,RUN=1234,ACTOR=5678;
const API='https://api.github.com/repos/'+REPO;
const inputs={MODE:'controlled',PUBLIC_NHL_DISPATCH_ENABLED:'yes',
  PUBLIC_NHL_NATIVE_SCHEDULES_DISABLED:'yes',PUBLIC_NHL_PILOT_POLICY:'public-nhl-pilot-v1',
  GITHUB_DISPATCH_ACTOR_ID:String(ACTOR),GITHUB_READ_TOKEN:'read-fixture',GITHUB_DISPATCH_TOKEN:'write-fixture',GITHUB_PUBLIC_CHECKS_TOKEN:'checks-fixture'};
const when=m=>new Date(Date.now()-m*MIN).toISOString();
function fixture({dispatchStatus=200,failRead=false,redirectRead=false,invalidAggregate=false,invalidExact=false,stalePRs=false,invalidCandidateMetadata=false}={}){
  const calls=[];let created=null,terminal=false;
  const compact=metadataFixture({basic:when(45),season:when(stalePRs?600:1),historical:when(1)});
  const candidates=['basic','season'].map((key,i)=>({number:545+i,state:'open',draft:false,mergeable:true,title:JOBS[key].title,
    head:{ref:JOBS[key].branch,sha:(i+2).toString(16).repeat(40),repo:{full_name:REPO}},
    base:{ref:'main',sha:'d'.repeat(40)}}));
  async function outbound(req){
    const u=new URL(req.url);
    calls.push({method:req.method,path:u.pathname,query:u.search});
    assert.ok(req.url.startsWith(API+'/'),'unexpected outbound URL');
    if(req.method==='POST'){
      assert.equal(req.headers.get('authorization'),'Bearer write-fixture');
      assert.equal(u.pathname,'/repos/'+REPO+'/actions/workflows/'+JOBS.basic.file+'/dispatches');
      assert.deepEqual(await req.json(),{ref:'main',inputs:{publish:true}});
      created=new Date().toISOString();
      return dispatchStatus===200?Response.json({workflow_run_id:RUN}):new Response(null,{status:dispatchStatus,headers:dispatchStatus===302?{Location:'https://example.invalid/never-follow'}:{}});
    }
    assert.equal(req.method,'GET');
    assert.equal(req.headers.get('authorization'),u.pathname.endsWith('/check-runs')?'Bearer checks-fixture':'Bearer read-fixture');
    if(failRead)return new Response(null,{status:429});
    if(redirectRead)return new Response(null,{status:302,headers:{Location:'https://example.invalid/never-follow'}});
    if(u.pathname.endsWith('/branches/main'))return Response.json({commit:{sha:MAIN}});
    if(u.pathname.endsWith('/actions/runs/'+RUN)){
      assert.ok(created);
      return Response.json({id:RUN,repository:{full_name:REPO},head_repository:{full_name:REPO},
        event:'workflow_dispatch',head_branch:'main',head_sha:MAIN,
        path:'.github/workflows/'+JOBS.basic.file+'@main',actor:{id:ACTOR},triggering_actor:{id:ACTOR},
        run_attempt:1,created_at:created,updated_at:new Date().toISOString(),
        status:terminal?'completed':'in_progress',conclusion:terminal?'success':null});
    }
    if(u.pathname.endsWith('/actions/runs')&&invalidAggregate)
      return Response.json({total_count:1,workflow_runs:[]});
    if(u.pathname.includes('/actions/workflows/')&&u.searchParams.has('status')&&invalidExact)
      return Response.json({total_count:1,workflow_runs:[]});
    if(u.pathname.includes('/actions/workflows/')||u.pathname.endsWith('/actions/runs'))return Response.json({total_count:0,workflow_runs:[]});
    if(stalePRs&&u.pathname.includes('/pulls/'))return Response.json(candidates.find(p=>p.number===Number(u.pathname.split('/').pop())));
    if(stalePRs&&u.pathname.includes('/compare/')){
      const candidate=candidates.find(p=>u.pathname.endsWith(p.head.sha));
      const key=['basic','season'].find(k=>JOBS[k].branch===candidate?.head.ref);
      assert.ok(key);
      const path=JOBS[key].path,sourceSha='f'.repeat(40);
      const record=JSON.stringify({version:1,path,blobSha:sourceSha,timestamp:when(40)});
      const content=record+'\n';
      const sha=createHash('sha1').update('blob '+Buffer.byteLength(content)+'\0'+content).digest('hex');
      const patch='@@ -1 +1 @@\n-{}\n+'+record;
      return Response.json({status:'diverged',behind_by:1,files:[
        {filename:path,status:'modified',sha:sourceSha},
        {filename:metadataPath(path),status:'modified',sha:invalidCandidateMetadata&&key==='basic'?'e'.repeat(40):sha,patch},
      ]});
    }
    if(stalePRs&&u.pathname.endsWith('/check-runs'))return Response.json({total_count:2,check_runs:['frontend-smoke','browser-smoke'].map(name=>({name,status:'completed',conclusion:'success',app:{slug:'github-actions'}}))});
    if(stalePRs&&u.pathname.includes('/contents/')&&u.searchParams.get('ref')!==MAIN){
      const p=candidates.find(p=>p.head.sha===u.searchParams.get('ref'));
      const key=['basic','season'].find(k=>JOBS[k].branch===p?.head.ref);
      assert.ok(key);return Response.json({[JOBS[key].field]:when(40)});
    }
    if(u.pathname.includes('/contents/')){
      assert.equal(u.searchParams.get('ref'),MAIN);
      if(u.pathname.endsWith('/contents/data'))return Response.json(compact.directory);
      const name=u.pathname.split('/contents/')[1];assert.ok(compact.payloads[name]);return Response.json(compact.payloads[name]);
    }
    if(u.pathname.endsWith('/pulls'))return Response.json(stalePRs?candidates:[]);
    throw new Error('unexpected fixture route');
  }
  return {outbound,calls,finish(){terminal=true},posts(){return calls.filter(c=>c.method==='POST').length}};
}
const options=(dir,bindings,outbound)=>({modules:true,modulesRoot:root,scriptPath:join(root,'integrated-worker.mjs'),
  compatibilityDate:'2025-11-01',cf:false,bindings,durableObjects:{PUBLIC_NHL_COORDINATOR:{className:'PublicNHLCoordinator',useSQLite:true}},
  durableObjectsPersist:dir,outboundService:outbound});
async function isolated(t,fixture,bindings,fn,diagnostic=false){
  const dir=await mkdtemp(join(tmpdir(),'public-nhl-workerd-'));
  let mf;
  const start=async (b=bindings)=>{if(mf)await mf.dispose();const opts=options(dir,b,fixture.outbound);if(diagnostic)opts.scriptPath=join(root,'runtime-fixture.mjs');mf=new Miniflare(opts);return mf;};
  try{await start();await fn({start,mf:()=>mf,tick:async()=> (await mf.getWorker()).scheduled({cron:'*/5 * * * *'})});}
  finally{if(mf)await mf.dispose();await rm(dir,{recursive:true,force:true});}
}
test('real workerd: disabled and unauthorized modes have no outbound traffic or public endpoint',async t=>{
  const f=fixture();
  await isolated(t,f,{MODE:'disabled'},async({start,mf,tick})=>{
    assert.equal((await tick()).outcome,'ok');
    assert.equal((await mf().dispatchFetch('https://example.test/tick',{method:'POST'})).status,404);
    await start({...inputs,PUBLIC_NHL_DISPATCH_ENABLED:'no'});
    assert.equal((await tick()).outcome,'ok');assert.equal(f.calls.length,0);
  });
});
test('real workerd: shadow cron reads only, never calls dispatcher',async t=>{
  const f=fixture();
  await isolated(t,f,{MODE:'shadow',GITHUB_READ_TOKEN:'read-fixture'},async({tick,mf})=>{
    assert.equal((await tick()).outcome,'ok');assert.equal(f.posts(),0);
    assert.ok(f.calls.every(call=>!new URLSearchParams(call.query).has('event')));
    assert.equal(f.calls.length,16);assert.equal(f.calls.filter(c=>['basic','season','historical'].some(k=>c.path.endsWith('/contents/'+JOBS[k].path))).length,0);
    assert.equal((await mf().dispatchFetch('https://public-nhl-coordinator.invalid/observe',{method:'POST'})).status,404);
  });
});
test('real workerd: controlled ticks persist one acknowledged run and reconcile after restart',async t=>{
  const f=fixture();
  await isolated(t,f,inputs,async({start,mf,tick})=>{
    const a=await tick();assert.equal(a.outcome,'ok');assert.equal(f.posts(),1);
    // Separate internal invocations perform 16 GETs and 16 GETs + 1 POST.
    assert.equal(f.calls.length,33);
    for(const job of Object.values(JOBS)){
      const history=f.calls.filter(call=>call.path.endsWith('/'+job.file+'/runs'));
      assert.equal(history.length,2);
      assert.ok(history.every(call=>new URLSearchParams(call.query).get('event')==='workflow_dispatch'));
    }
    const results=await Promise.all([tick(),tick()]);
    assert.ok(results.every(x=>x.outcome==='ok'));assert.equal(f.posts(),1);
    await start();
    assert.equal((await tick()).outcome,'ok');assert.equal(f.posts(),1);
    assert.ok(f.calls.some(c=>c.path.endsWith('/actions/runs/'+RUN)));
    f.finish();assert.equal((await tick()).outcome,'ok');
    assert.equal((await tick()).outcome,'ok');assert.equal(f.posts(),1);
    // No HTTP access to internal coordinator through the public Worker.
    assert.equal((await mf().dispatchFetch('https://public-nhl-coordinator.invalid/tick',{method:'POST'})).status,404);
  });
});
test('real workerd: unacknowledged dispatch is never retried after restart',async t=>{
  const f=fixture({dispatchStatus:204});
  await isolated(t,f,inputs,async({start,tick})=>{
    assert.equal((await tick()).outcome,'ok');assert.equal(f.posts(),1);
    await start();assert.equal((await tick()).outcome,'ok');assert.equal(f.posts(),1);
    assert.ok(!f.calls.some(c=>c.path.endsWith('/actions/runs/'+RUN)));
  });
});
test('real workerd: API 429 prevents any dispatch',async t=>{
  const f=fixture({failRead:true});
  await isolated(t,f,inputs,async({tick})=>{
    const result=await tick();assert.notEqual(result.outcome,'ok');
    assert.equal(f.posts(),0);assert.equal(f.calls.length,1);
  });
});

test('real workerd diagnostic: direct HTTP, authenticated reader and scheduled exception',async t=>{
  const f=fixture();
  await isolated(t,f,{MODE:'shadow',GITHUB_READ_TOKEN:'read-fixture'},async({mf,tick})=>{
    const report=await (await mf().dispatchFetch('https://example.test/test-runtime-probe')).json();
    console.log('ISOLATED_PUBLIC_NHL_RUNTIME_PROBE',JSON.stringify(report));
    const result=await tick();
    console.log('ISOLATED_PUBLIC_NHL_SCHEDULED_PROBE',JSON.stringify({result,calls:f.calls.length}));
    assert.equal(report.directStatus,200);
    assert.deepEqual(report.reader,{commit:{sha:MAIN}});
    assert.equal(result.outcome,'ok');
  },true);
});

test('real workerd: read redirect never followed and prevents dispatch',async t=>{
  const f=fixture({redirectRead:true});
  await isolated(t,f,inputs,async({tick})=>{
    assert.notEqual((await tick()).outcome,'ok');
    assert.equal(f.calls.length,1);assert.equal(f.posts(),0);
  });
});
test('real workerd: dispatch redirect is uncertain and cannot trigger a second POST',async t=>{
  const f=fixture({dispatchStatus:302});
  await isolated(t,f,inputs,async({start,tick})=>{
    assert.equal((await tick()).outcome,'ok');assert.equal(f.posts(),1);
    await start();assert.equal((await tick()).outcome,'ok');assert.equal(f.posts(),1);
    assert.ok(f.calls.every(c=>c.path.startsWith('/repos/'+REPO+'/')));
  });
});

test('real workerd: malformed aggregate uses exact read-only fallback',async t=>{
  const f=fixture({invalidAggregate:true});
  await isolated(t,f,{MODE:'shadow',GITHUB_READ_TOKEN:'read-fixture'},async({tick})=>{
    assert.equal((await tick()).outcome,'ok');
    assert.equal(f.calls.length,36);assert.equal(f.posts(),0);
  });
});
test('real workerd: malformed exact evidence remains a failed tick',async t=>{
  const f=fixture({invalidAggregate:true,invalidExact:true});
  await isolated(t,f,{MODE:'shadow',GITHUB_READ_TOKEN:'read-fixture'},async({tick})=>{
    assert.notEqual((await tick()).outcome,'ok');
    assert.equal(f.calls.length,10);assert.equal(f.posts(),0);
    assert.ok(!f.calls.some(c=>c.path.includes('/contents/')));
  });
});

test('real workerd: reuses verified metadata for stale PRs and falls back on a hash mismatch',async t=>{
  for(const invalidCandidateMetadata of [false,true]){
    const f=fixture({stalePRs:true,invalidCandidateMetadata});
    await isolated(t,f,{MODE:'shadow',GITHUB_READ_TOKEN:'read-fixture',GITHUB_PUBLIC_CHECKS_TOKEN:'checks-fixture'},async({tick})=>{
      assert.equal((await tick()).outcome,'ok');assert.equal(f.posts(),0);
      assert.equal(f.calls.length,invalidCandidateMetadata?23:22);
      assert.equal(f.calls.filter(c=>c.path.endsWith('/check-runs')).length,2);
      const candidateReads=f.calls.filter(c=>c.path.includes('/contents/')&&!c.query.endsWith(MAIN));
      assert.deepEqual(candidateReads.map(c=>c.path),invalidCandidateMetadata?['/repos/'+REPO+'/contents/'+JOBS.basic.path]:[]);
    });
  }
});

test('lineup observer distinguishes current publication, due refresh and stale goalie evidence', async () => {
  const now = Date.parse('2026-12-12T18:00:00Z');
  const feeds = {
    'lineups.json': { fetchedAt: '2026-12-12T17:59:59Z', rosterValidated: true, teams: {} },
    'starting_goalies.json': { updatedAt: '2026-12-12T17:40:00Z', teams: {}, status: 'partial' },
    'rotowire_goalies_diagnostic.json': { checkedAt: '2026-12-12T17:30:00Z', matches: [] },
  };
  const fetcher = async (target, options) => {
    const url = new URL(target);
    assert.equal(url.origin, 'https://petrmalatnhl19.github.io');
    assert.equal(url.searchParams.get('lineup_freshness_slot'), String(Math.floor(now / (5 * MIN))));
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'manual');
    return Response.json(feeds[url.pathname.split('/').pop()]);
  };
  const report = await observeLineupFreshness(now, { fetcher, clock: () => now });
  assert.equal(report.state, 'stale');
  assert.deepEqual(Object.values(report.feeds).map(feed => feed.state), ['current', 'refresh_due', 'stale']);

  feeds['rotowire_goalies_diagnostic.json'].checkedAt = '2026-12-12T18:00:01Z';
  feeds['lineups.json'].rosterValidated = false;
  const invalid = await observeLineupFreshness(now, { fetcher, clock: () => now });
  assert.equal(invalid.state, 'unavailable');
  assert.equal(invalid.feeds.goalieCheck.error, 'future_timestamp');
  assert.equal(invalid.feeds.lineups.error, 'invalid_snapshot');
});

test('real workerd: lineup shadow reads only public files and preserves the existing dispatch path', async t => {
  const f = fixture();
  const publicCalls = [];
  const previousOutbound = f.outbound;
  f.outbound = async req => {
    const url = new URL(req.url);
    if (url.origin !== 'https://petrmalatnhl19.github.io') return previousOutbound(req);
    publicCalls.push(url.pathname.split('/').pop());
    assert.equal(req.method, 'GET');
    assert.equal(req.headers.has('authorization'), false);
    return new Response(null, { status: 503 });
  };
  await isolated(t, f, { ...inputs, LINEUP_FRESHNESS_MODE: 'shadow' }, async ({ tick }) => {
    assert.equal((await tick()).outcome, 'ok');
    assert.deepEqual(publicCalls.sort(), ['lineups.json', 'rotowire_goalies_diagnostic.json', 'starting_goalies.json']);
    assert.equal(f.posts(), 1);
  });
});

test('lineup refresh reserves once and waits for one merged PR and three newer public timestamps', async () => {
  const started = Date.parse('2026-12-12T18:00:00Z');
  let now = started, stored, posts = 0, merged = false, active = true;
  const stamp = time => new Date(time).toISOString();
  const observationAt = (time, fresh = time) => ({
    state: 'refresh_due',
    checkedAt: stamp(time),
    feeds: Object.fromEntries(['lineups', 'starters', 'goalieCheck'].map(
      key => [key, { timestamp: stamp(fresh - 25 * MIN) }],
    )),
  });
  const pr = { number: 705, body: 'Source workflow run: 1234',
    head: { ref: 'automation/refresh-nhl-lineups', repo: { full_name: REPO } },
    base: { ref: 'main', repo: { full_name: REPO } }, state: 'open' };
  const read = async path => {
    if (path.includes('/workflows/lineups.yml/runs')) {
      return { total_count: +active, workflow_runs: active ? [{}] : [] };
    }
    if (path.startsWith('/pulls?')) return path.includes('state=open') ? [] : [pr];
    if (path === '/actions/runs/1234') {
      return { id: 1234, event: 'workflow_dispatch', run_attempt: 1, head_branch: 'main',
        path: '.github/workflows/lineups.yml', actor: { id: ACTOR }, triggering_actor: { id: ACTOR },
        repository: { full_name: REPO }, head_repository: { full_name: REPO }, created_at: stamp(started),
        status: 'completed', conclusion: 'success' };
    }
    assert.equal(path, '/pulls/705');
    return { ...pr, state: merged ? 'closed' : 'open', merged,
      merged_at: merged ? stamp(started + MIN) : null };
  };
  const storage = {
    get: async () => structuredClone(stored),
    put: async (_, value) => { stored = structuredClone(value); },
  };
  const send = async request => {
    assert.equal(stored.pending.runId, null);
    assert.deepEqual(request, { path: '/actions/workflows/lineups.yml/dispatches',
      body: { ref: 'main', inputs: { cloudflare: true } } });
    posts++;
    return Response.json({ workflow_run_id: 1234 });
  };
  const tick = (observation = observationAt(now)) => lineupRefreshTick({
    observation, read, send, storage, actorId: ACTOR, clock: () => now,
  });

  assert.equal((await tick()).reason, 'lineup_run_active');
  active = false;
  assert.equal((await tick()).status, 'acknowledged');
  now += 5 * MIN;
  const allNew = observationAt(now, now + 23 * MIN);
  assert.equal((await tick(allNew)).status, 'awaiting_publication');
  merged = true;
  const oneOld = structuredClone(allNew);
  oneOld.feeds.starters.timestamp = stamp(started - 25 * MIN);
  assert.equal((await tick(oneOld)).status, 'awaiting_publication');
  assert.equal((await tick(allNew)).status, 'published');
  assert.equal((await tick()).reason, 'lineup_cooldown');
  assert.equal(posts, 1);
});

test('lineup refresh keeps an ambiguous dispatch locked across ticks', async () => {
  let stored, writes = 0;
  let now = Date.parse('2026-12-12T18:00:00Z');
  const storage = { get: async () => stored, put: async (_, row) => { stored = structuredClone(row); } };
  const read = async path => path.startsWith('/pulls?') ? [] : { total_count: 0, workflow_runs: [] };
  const send = async () => { writes++; return new Response(null, { status: 204 }); };
  const tick = () => lineupRefreshTick({ storage, read, send, clock: () => now, actorId: ACTOR,
    observation: { state: 'stale', checkedAt: new Date(now).toISOString(), feeds: Object.fromEntries(
      ['lineups', 'starters', 'goalieCheck'].map(key => [key, { timestamp: new Date(now - 40 * MIN).toISOString() }]),
    ) } });
  assert.equal((await tick()).reason, 'lineup_run_id_missing');
  now += 60 * MIN;
  assert.equal((await tick()).reason, 'dispatch_not_acknowledged');
  assert.equal(writes, 1);
});

test('real workerd: lineup dispatch is gated separately and shares no public-job reservation', async t => {
  const f = fixture();
  const previousOutbound = f.outbound;
  const lineupPosts = [];
  f.outbound = async req => {
    const url = new URL(req.url);
    if (url.origin === 'https://petrmalatnhl19.github.io') {
      const file = url.pathname.split('/').pop();
      const stamp = when(30);
      const data = file === 'lineups.json' ? { fetchedAt: stamp, rosterValidated: true, teams: {} } :
        file === 'starting_goalies.json' ? { updatedAt: stamp, teams: {} } : { checkedAt: stamp, matches: [] };
      return Response.json(data);
    }
    if (url.pathname.endsWith('/lineups.yml/dispatches')) {
      assert.equal(req.method, 'POST');
      assert.equal(req.headers.get('authorization'), 'Bearer write-fixture');
      lineupPosts.push(await req.json());
      return Response.json({ workflow_run_id: 2345 });
    }
    return previousOutbound(req);
  };
  const control = { ...inputs, LINEUP_FRESHNESS_MODE: 'controlled' };
  await isolated(t, f, control, async ({ tick, start, mf }) => {
    assert.equal((await tick()).outcome, 'ok');
    assert.equal(lineupPosts.length, 0);
    await start({ ...control, LINEUP_NATIVE_SCHEDULES_DISABLED: 'yes' });
    assert.equal((await tick()).outcome, 'ok');
    assert.deepEqual(lineupPosts, [{ ref: 'main', inputs: { cloudflare: true } }]);
    assert.equal(f.posts(), 1);
    assert.equal((await mf().dispatchFetch('https://public-nhl-coordinator.invalid/lineup-refresh',{method:'POST'})).status,404);
  });
});

test('lineup refresh regenerates only the exact overdue data PR behind main after green checks', async () => {
  const started = Date.parse('2026-12-13T00:00:00Z');
  let now = started, stored, posts = 0, checksReady = false, changeHead = false, active = false;
  const stamp = time => new Date(time).toISOString();
  const head = 'c'.repeat(40);
  const pr = { number: 726, body: 'Source workflow run: 1234',
    head: { ref: 'automation/refresh-nhl-lineups', repo: { full_name: REPO }, sha: head },
    base: { ref: 'main', repo: { full_name: REPO } }, state: 'open', draft: false,
    merged: false, mergeable_state: 'behind' };
  const read = async path => {
    if (path.includes('/workflows/lineups.yml/runs')) {
      return { total_count: +active, workflow_runs: active ? [{}] : [] };
    }
    if (path.startsWith('/pulls?')) {
      if (path.includes('state=open')) {
        return stored?.pending ? [changeHead ? { ...pr, head: { ...pr.head, sha: 'd'.repeat(40) } } : pr] : [];
      }
      return [pr];
    }
    if (path === '/actions/runs/1234') {
      return { id: 1234, event: 'workflow_dispatch', run_attempt: 1, head_branch: 'main',
        path: '.github/workflows/lineups.yml', actor: { id: ACTOR }, triggering_actor: { id: ACTOR },
        repository: { full_name: REPO }, head_repository: { full_name: REPO }, created_at: stamp(started),
        status: 'completed', conclusion: 'success' };
    }
    if (path === '/commits/' + head + '/check-runs?per_page=100') {
      const rows = ['frontend-smoke', 'browser-smoke'].map(name => ({
        name, status: 'completed', conclusion: 'success', app: { slug: 'github-actions' },
      }));
      return { total_count: rows.length, check_runs: checksReady ? rows : rows.slice(0, 1) };
    }
    assert.equal(path, '/pulls/726');
    return pr;
  };
  const storage = {
    get: async () => structuredClone(stored),
    put: async (_, value) => { stored = structuredClone(value); },
  };
  const send = async () => Response.json({ workflow_run_id: 1234 + posts++ });
  const tick = () => lineupRefreshTick({
    observation: { state: 'stale', checkedAt: stamp(now), feeds: Object.fromEntries(
      ['lineups', 'starters', 'goalieCheck'].map(key => [key, { timestamp: stamp(started - 30 * MIN) }]),
    ) }, read, send, storage, actorId: ACTOR, clock: () => now,
  });

  assert.equal((await tick()).status, 'acknowledged');
  now += 4 * MIN;
  assert.equal((await tick()).status, 'awaiting_publication');
  now += MIN;
  assert.equal((await tick()).reason, 'lineup_recovery_checks_unverified');
  assert.equal(stored.pending.runId, 1234);
  checksReady = true;
  changeHead = true;
  assert.equal((await tick()).reason, 'lineup_recovery_pr_changed');
  changeHead = false;
  active = true;
  assert.equal((await tick()).reason, 'lineup_run_active');
  active = false;
  assert.deepEqual(await tick(), { status: 'acknowledged', runId: 1235, replacedRunId: 1234, pr: 726 });
  assert.equal(stored.pending.runId, 1235);
  assert.equal(posts, 2);
});

test('real workerd: RotoWire recovery remains independent, shadow-only by default and durable',async t=>{
  const f=fixture();
  const original=f.outbound;
  const calls=[];
  let requested=null,attempt=null,completed=false;
  f.outbound=async req=>{
    const url=new URL(req.url);
    const workflow='/actions/workflows/core43-rotowire-observations.yml';
    const own=url.pathname.includes(workflow)||url.pathname.endsWith('/actions/runs/9091');
    if(!own)return original(req);
    calls.push({method:req.method,path:url.pathname});
    assert.ok(req.url.startsWith(API+'/'));
    if(req.method==='POST'){
      assert.ok(url.pathname.endsWith(workflow+'/dispatches'));
      assert.equal(req.headers.get('authorization'),'Bearer write-fixture');
      const body=await req.json();
      assert.equal(body.ref,'main');
      assert.match(body.inputs.scheduler_attempt_id,/^\d{13}$/);
      assert.deepEqual(Object.keys(body.inputs),['scheduler_attempt_id']);
      requested=new Date().toISOString();attempt=body.inputs.scheduler_attempt_id;
      return Response.json({workflow_run_id:9091});
    }
    assert.equal(req.method,'GET');
    assert.equal(req.headers.get('authorization'),'Bearer read-fixture');
    if(url.pathname.endsWith('/actions/runs/9091')){
      assert.ok(requested&&attempt);
      return Response.json({id:9091,repository:{full_name:REPO},head_repository:{full_name:REPO},
        head_branch:'main',path:'.github/workflows/core43-rotowire-observations.yml',
        event:'workflow_dispatch',display_title:'RotoWire scheduler '+attempt,
        actor:{id:ACTOR},triggering_actor:{id:ACTOR},run_attempt:1,
        created_at:requested,updated_at:requested,status:completed?'completed':'in_progress',
        conclusion:completed?'success':null});
    }
    if(url.searchParams.has('status'))return Response.json({total_count:0,workflow_runs:[]});
    return Response.json({total_count:1,workflow_runs:[{id:9090,repository:{full_name:REPO},head_repository:{full_name:REPO},
      head_branch:'main',path:'.github/workflows/core43-rotowire-observations.yml',
      event:'schedule',status:'completed',conclusion:'success',created_at:when(26),updated_at:when(25)}]});
  };
  const writes=()=>calls.filter(x=>x.method==='POST').length;
  const shadow={...inputs,ROTOWIRE_SCHEDULER_MODE:'shadow'};
  const control={...inputs,ROTOWIRE_SCHEDULER_MODE:'controlled',ROTOWIRE_SCHEDULER_ENABLED:'yes',
    ROTOWIRE_SCHEDULER_POLICY:'rotowire-recovery-v1'};
  await isolated(t,f,shadow,async({start,mf,tick})=>{
    assert.equal((await tick()).outcome,'ok');
    assert.ok(calls.length>0);assert.equal(writes(),0);
    await start({...control,ROTOWIRE_SCHEDULER_ENABLED:'no'});
    assert.equal((await tick()).outcome,'ok');assert.equal(writes(),0);
    await start(control);
    assert.equal((await tick()).outcome,'ok');assert.equal(writes(),1);
    await start(control);
    assert.equal((await tick()).outcome,'ok');assert.equal(writes(),1);
    completed=true;
    assert.equal((await tick()).outcome,'ok');assert.equal(writes(),1);
    assert.equal((await tick()).outcome,'ok');assert.equal(writes(),1);
    assert.equal((await mf().dispatchFetch('https://public-nhl-coordinator.invalid/rotowire-refresh',{method:'POST'})).status,404);
  });
});

test('lineup refresh releases a superseded reservation only after a newer merged publication and all three public feeds',async()=>{
  // Reproduce Dec 16–17: the old PR marker was overwritten by a newer run.
  const started=Date.parse('2026-12-16T03:05:57Z');
  const newerStart=Date.parse('2026-12-17T20:44:34Z');
  const mergedAt=Date.parse('2026-12-17T20:49:19Z');
  const now=Date.parse('2026-12-17T21:00:56Z');
  const stamp=t=>new Date(t).toISOString();
  const oldId=49707092616,newId=50153444207;
  const pr={number:1069,state:'closed',merged:true,merged_at:stamp(mergedAt),
    merge_commit_sha:'f'.repeat(40),body:'Source workflow run: '+newId,
    head:{ref:'automation/refresh-nhl-lineups',repo:{full_name:REPO}},
    base:{ref:'main',repo:{full_name:REPO}}};
  const oldRun={id:oldId,event:'workflow_dispatch',run_attempt:1,head_branch:'main',
    path:'.github/workflows/lineups.yml',actor:{id:ACTOR},triggering_actor:{id:ACTOR},
    repository:{full_name:REPO},head_repository:{full_name:REPO},created_at:stamp(started),
    status:'completed',conclusion:'success'};
  const newRun={...oldRun,id:newId,created_at:stamp(newerStart),updated_at:stamp(newerStart+MIN)};
  const original={pending:{runId:oldId,requestedAt:started,before:Array(3).fill(started-40*MIN)},closedAt:null};
  const observation={state:'current',checkedAt:stamp(now),feeds:Object.fromEntries(
    ['lineups','starters','goalieCheck'].map(k=>[k,{timestamp:stamp(newerStart+30_000)}]))};

  async function scenario({list=[pr],detail=pr,replacement=newRun,obs=observation,active=false,open=[],old=oldRun}={}){
    let stored=structuredClone(original),writes=0,posts=0;
    const storage={get:async()=>structuredClone(stored),put:async(_,x)=>{writes++;stored=structuredClone(x);}};
    const read=async path=>{
      if(path==='/actions/runs/'+oldId)return old;
      if(path==='/actions/runs/'+newId)return replacement;
      if(path==='/pulls/1069')return detail;
      if(path.startsWith('/pulls?'))return path.includes('state=open')?open:list;
      if(path.includes('/workflows/lineups.yml/runs'))return {total_count:+active,workflow_runs:active?[{}]:[]};
      throw Error('unexpected path '+path);
    };
    const r=await lineupRefreshTick({observation:obs,storage,read,actorId:ACTOR,clock:()=>now,
      send:async()=>{posts++;throw Error('must never dispatch during reconciliation');}});
    assert.equal(posts,0);
    return {r,stored,writes};
  }
  const ok=await scenario();
  assert.equal(ok.r.status,'superseded_by_verified_publication');
  assert.equal(ok.r.replacementRunId,newId);
  assert.equal(ok.stored.pending,null);
  assert.equal(ok.stored.closedAt,now);
  assert.deepEqual(ok.stored.lastSupersession,{runId:oldId,replacementRunId:newId,pr:1069,
    mergeSha:pr.merge_commit_sha,observedAt:now});
  assert.equal(ok.writes,1);

  const oneOld=structuredClone(observation);
  oneOld.feeds.starters.timestamp=stamp(started-1);
  const oldForReplacement=structuredClone(observation);
  oldForReplacement.feeds.goalieCheck.timestamp=stamp(newerStart-1);
  for(const opts of [
    {list:[]},{detail:{...pr,merged:false}},{detail:{...pr,merge_commit_sha:null}},
    {detail:{...pr,body:'Source workflow run: 50153444208'}},
    {detail:{...pr,body:pr.body+'\nSource workflow run: 50153444208'}},
    {detail:{...pr,merged_at:stamp(now+MIN)}},
    {detail:{...pr,head:{...pr.head,repo:{full_name:'foreign/repo'}}}},
    {list:[pr,{...pr,number:1070}]},
    {replacement:{...newRun,conclusion:'failure'}},
    {replacement:{...newRun,head_branch:'other'}},
    {replacement:{...newRun,path:'.github/workflows/other.yml'}},
    {replacement:{...newRun,created_at:stamp(started-MIN)}},
    {replacement:{...newRun,created_at:stamp(mergedAt+MIN)}},
    {obs:oneOld},{obs:oldForReplacement},
    {obs:{...observation,checkedAt:stamp(now-2*MIN)}},
    {active:true},{open:[{...pr,state:'open'}]},
    {old:{...oldRun,actor:{id:ACTOR+1}}}
  ]){
    const denied=await scenario(opts);
    assert.notEqual(denied.r.status,'superseded_by_verified_publication');
    assert.equal(denied.writes,0);
    assert.equal(denied.stored.pending.runId,oldId);
  }
});
