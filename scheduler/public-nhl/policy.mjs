// Public NHL scheduler: deterministic, fail-closed planning. No writes or credentials.
export const REPO = 'petrmalatnhl19/banger-nhl-live';
const minute = 60_000;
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
  const recent={};
  for(const key of Object.keys(JOBS)) {
    const run=obs.latest[key];
    if(run===null) { recent[key]=false; continue; }
    if(!run || run.status!=='completed' || !Number.isSafeInteger(run.id) || run.id<=0) return stop('uncertain_run');
    const a=age(run.created_at,now);
    if(a===null) return stop('invalid_run_timestamp');
    recent[key]=a<JOBS[key].interval;
  }
  if(!Array.isArray(obs.prs)) return stop('unknown_pull_requests');
  if(obs.prs.length>1) return stop('multiple_public_data_prs');
  if(obs.prs.length===1) {
    const pr=obs.prs[0], key=identifyPR(pr);
    if(!key) return stop('unexpected_pull_request');
    if(pr.mergeable!==true || pr.base?.sha!==obs.main ||
       obs.comparison?.status!=='ahead'||obs.comparison?.behind_by!==0) return stop('pr_requires_rebase_or_refresh');
    if(!readyChecks(obs.checks)) return stop('ci_not_ready');
    const maxAge=key==='basic'?30*minute:120*minute;
    const candidateAge=age(obs.candidateTimestamp,now);
    const publishedAge=age(obs.snapshots?.[key],now);
    if(candidateAge===null||publishedAge===null||candidateAge>maxAge||candidateAge>=publishedAge)
      return stop('candidate_stale_or_not_newer');
    return recent.review ? stop('review_cooldown') :
      {action:'review',reason:'validated_pr_ready',pr:pr.number,head:pr.head.sha};
  }
  if(!obs.snapshots) return stop('unknown_snapshots');
  const due=[];
  for(const key of IMPORTS) {
    const a=age(obs.snapshots[key],now);
    if(a===null) return stop('invalid_snapshot_timestamp');
    if(a>=JOBS[key].interval&&!recent[key]) due.push({key,overdue:a/JOBS[key].interval});
  }
  due.sort((a,b)=>b.overdue-a.overdue||IMPORTS.indexOf(a.key)-IMPORTS.indexOf(b.key));
  return due.length ? {action:due[0].key,reason:'snapshot_due'} : stop('current_or_cooldown');
}
