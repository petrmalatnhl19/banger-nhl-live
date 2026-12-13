// Public NHL scheduler: deterministic, fail-closed planning. No writes or credentials.
export const REPO = 'petrmalatnhl19/banger-nhl-live';
const minute = 60_000;
const recoveryCooldown = 30 * minute;
export const JOBS = Object.freeze({
  basic: Object.freeze({file:'public-nhl-data.yml', path:'data/nhl.json', field:'updatedAt', interval:15*minute,
    branch:'automation/refresh-public-nhl-basic', title:'Automated public NHL basic data refresh', input:'publish'}),
  season: Object.freeze({file:'public-nhl-season.yml', path:'data/player-stats.json', field:'updatedAt', interval:120*minute,
    branch:'automation/refresh-public-nhl-season', title:'Automated public NHL season statistics refresh', input:'publish'}),
  historical: Object.freeze({file:'public-nhl-historical.yml', path:'data/historical-special-teams.json', field:'generatedAt', interval:360*minute,
    branch:'automation/refresh-public-nhl-historical', title:'Automated public NHL historical special teams refresh', input:'publish'}),
  review: Object.freeze({file:'public-nhl-merge-preview.yml', interval:10*minute, input:'merge'})
});
export const IMPORTS = ['basic','season','historical'];
export const ACTIVE = ['queued','in_progress','waiting','requested','pending'];
export const REQUIRED_CHECKS = ['frontend-smoke','browser-smoke'];
const complete = new Set(['success','skipped','neutral']);
const sha = x => typeof x === 'string' && /^[a-f0-9]{40}$/.test(x);
export const validSHA = sha;
const stop = reason => ({action:null, reason});
export function age(stamp, now) {
  if(typeof stamp!=='string' || !/(Z|[+-]\d\d:\d\d)$/.test(stamp)) return null;
  const time=Date.parse(stamp);
  if(!Number.isFinite(time)||time>now+2*minute) return null;
  return Math.max(0,now-time);
}
function readyChecks(checks) {
  return Array.isArray(checks) && checks.length>0 &&
    checks.every(c=>c.status==='completed' && complete.has(c.conclusion)) &&
    REQUIRED_CHECKS.every(name=>checks.some(c=>c.name===name && c.status==='completed' &&
      c.conclusion==='success' && c.app?.slug==='github-actions'));
}
function chooseImport(candidates, latest) {
  const basic = candidates.find(candidate => candidate.action === 'basic');
  // Give an eligible BASIC job the next slot after a slower collector, so
  // simultaneous long-overdue jobs cannot displace BASIC repeatedly.
  const basicRun = Date.parse(latest.basic?.created_at) || 0;
  if (basic && IMPORTS.some(key => key !== 'basic' && Date.parse(latest[key]?.created_at) > basicRun)) {
    return basic;
  }
  return candidates.sort((a,b)=>b.overdue-a.overdue||IMPORTS.indexOf(a.action)-IMPORTS.indexOf(b.action))[0];
}
export function identifyPR(pr) {
  const key=IMPORTS.find(k=>JOBS[k].branch===pr?.head?.ref);
  return key && pr.title===JOBS[key].title && pr.state==='open' && pr.draft===false &&
    pr.head?.repo?.full_name===REPO && pr.base?.ref==='main' &&
    Number.isSafeInteger(pr.number) && pr.number>0 && sha(pr.head?.sha) ? key : null;
}
export function decide(obs, now) {
  if(!Number.isFinite(now)||!sha(obs?.main)||obs.complete!==true) return stop('incomplete_observation');
  if(!obs.active || Object.keys(JOBS).some(k=>typeof obs.active[k]!=='boolean')) return stop('unknown_active_runs');
  if(Object.values(obs.active).some(Boolean)) return stop('workflow_active');
  if(!obs.latest || !Object.keys(JOBS).every(k=>Object.hasOwn(obs.latest,k))) return stop('unknown_history');
  // A known run without a reliable timestamp or a nonterminal status is not idle.
  const runAges={};
  for(const key of Object.keys(JOBS)) {
    const run=obs.latest[key];
    if(run===null) { runAges[key]=Infinity; continue; }
    if(!run || run.status!=='completed' || !Number.isSafeInteger(run.id) || run.id<=0) return stop('uncertain_run');
    const a=age(run.created_at,now);
    if(a===null) return stop('invalid_run_timestamp');
    runAges[key]=a;
  }
  if(!Array.isArray(obs.prs)) return stop('unknown_pull_requests');
  let occupied=[];
  if(obs.prs.length){
    // All candidates must be independently identified and observed. A duplicate,
    // foreign or incomplete candidate never authorizes a refresh or review.
    const keys=obs.prs.map(identifyPR);
    if(keys.some(k=>!k)||new Set(keys).size!==keys.length||
       new Set(obs.prs.map(p=>p.number)).size!==keys.length) return stop('unexpected_pull_request');
    if(!Array.isArray(obs.candidates)||obs.candidates.length!==keys.length)
      return stop('incomplete_pr_evidence');
    const reviewable=[],refreshable=[];
    let heldCandidates=0;
    for(let i=0;i<keys.length;i++){
      const pr=obs.prs[i],key=keys[i];
      const ev=obs.candidates.find(e=>e?.number===pr.number&&e?.head===pr.head.sha);
      if(!ev||!sha(pr.base?.sha)||!Array.isArray(ev.checks))return stop('incomplete_pr_evidence');
      const c=ev.comparison;
      const current=c?.status==='ahead'&&c.behind_by===0&&pr.base.sha===obs.main;
      const behind=['diverged','behind'].includes(c?.status)&&Number.isSafeInteger(c.behind_by)&&c.behind_by>0;
      if(!current&&!behind)return stop('uncertain_pr_ancestry');
      const candidateAge=age(ev.timestamp,now),publishedAge=age(obs.snapshots?.[key],now);
      if(candidateAge===null||publishedAge===null)return stop('invalid_candidate_timestamp');
      const stale=candidateAge>(key==='basic'?30*minute:120*minute)||candidateAge>=publishedAge;
      if(current&&!stale&&pr.mergeable===true&&readyChecks(ev.checks)){
        reviewable.push({action:'review',reason:'validated_pr_ready',pr:pr.number,head:pr.head.sha,key});
        continue;
      }
      // Never replace a branch while required checks are pending or absent.
      // Completed failures can justify regeneration of stale data, never merge.
      const terminal=ev.checks.length>0&&ev.checks.every(c=>c.status==='completed'&&typeof c.conclusion==='string')&&
        REQUIRED_CHECKS.every(name=>ev.checks.some(c=>c.name===name&&c.app?.slug==='github-actions'));
      if((behind||stale)&&terminal&&typeof pr.mergeable==='boolean'){
        heldCandidates++;
        // A discarded candidate does not restart the normal collection interval.
        if(runAges[key]>=Math.min(recoveryCooldown,JOBS[key].interval)&&publishedAge>=JOBS[key].interval)
          refreshable.push({action:key,reason:behind?'candidate_behind_main':'candidate_stale_or_not_newer',
            pr:pr.number,head:pr.head.sha,overdue:publishedAge-JOBS[key].interval});
      }
    }
    // A verified, current candidate is more valuable than a new collection.
    // Python merge gate still independently reviews all payloads and refs.
    if(reviewable.length){
      if(runAges.review<JOBS.review.interval)return stop('review_cooldown');
      reviewable.sort((a,b)=>IMPORTS.indexOf(a.key)-IMPORTS.indexOf(b.key));
      const {key,...plan}=reviewable[0];return plan;
    }
    // Do not refresh any candidate while another has unresolved CI.
    if(obs.candidates.some(e=>!e.checks.length||e.checks.some(c=>c.status!=='completed')))return stop('ci_not_ready');
    if(refreshable.length){
      const {overdue,...plan}=chooseImport(refreshable,obs.latest);return plan;
    }
    if(heldCandidates!==keys.length)return stop('ci_not_ready');
    // Verified stale candidates stay in quarantine. While their own collectors
    // are cooling down, another category may collect without touching them.
    occupied=keys;
  }
  if(!obs.snapshots) return stop('unknown_snapshots');
  const due=[];
  for(const key of IMPORTS) {
    const a=age(obs.snapshots[key],now);
    if(a===null) return stop('invalid_snapshot_timestamp');
    // Rank by time past the deadline. Shorter target intervals should
    // not repeatedly send the same collector ahead of older overdue work.
    if(!occupied.includes(key)&&a>=JOBS[key].interval&&runAges[key]>=JOBS[key].interval)
      due.push({action:key,overdue:a-JOBS[key].interval});
  }
  if(due.length)return {action:chooseImport(due,obs.latest).action,reason:'snapshot_due'};
  return stop(occupied.length?'candidate_refresh_cooldown':'current_or_cooldown');
}
