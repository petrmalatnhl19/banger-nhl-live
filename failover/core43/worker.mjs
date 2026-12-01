// Isolated scheduler prototype. No GitHub dispatch endpoint or production credentials.
export const COOLDOWN = 30 * 60 * 1000;
export const WINDOW = 24 * 60 * 60 * 1000;
export const MAX_ATTEMPTS = 2;

export function init(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY, created INTEGER NOT NULL, outcome TEXT NOT NULL)');
  sql.exec('CREATE TABLE IF NOT EXISTS shadow_ticks (scheduled INTEGER PRIMARY KEY, checked INTEGER NOT NULL, state TEXT NOT NULL)');
}

export function reserve(storage, event, now, enabled) {
  if (enabled !== true) return 'disabled';
  if (event.trusted !== true || event.complete !== true || event.active !== false || event.stale !== true) return 'blocked';
  if (typeof event.id !== 'string' || !/^[0-9]{1,20}$/.test(event.id)) return 'invalid_event';
  return storage.transactionSync(() => {
    const sql = storage.sql;
    const duplicate = [...sql.exec('SELECT id FROM attempts WHERE id = ?', event.id)];
    if (duplicate.length) return 'duplicate';
    const recent = [...sql.exec('SELECT created FROM attempts WHERE created > ? ORDER BY created DESC', now-WINDOW)];
    if (recent.length >= MAX_ATTEMPTS) return 'limit';
    if (recent.length && now-recent[0].created < COOLDOWN) return 'cooldown';
    sql.exec('INSERT INTO attempts VALUES (?, ?, ?)', event.id, now, 'reserved');
    return 'reserved';
  });
}

// Test adapter only: reservation persists even if the outcome is uncertain.
export async function simulate(storage, event, now, enabled, adapter) {
  const state = reserve(storage,event,now,enabled);
  if (state !== 'reserved') return state;
  try {
    await adapter(event.id);
    storage.sql.exec('UPDATE attempts SET outcome = ? WHERE id = ?', 'simulated_success',event.id);
    return 'simulated_success';
  } catch {
    storage.sql.exec('UPDATE attempts SET outcome = ? WHERE id = ?', 'uncertain',event.id);
    return 'uncertain';
  }
}

export class Ledger {
  constructor(ctx, env) { this.storage=ctx.storage; init(this.storage.sql); }
  async fetch(request) {
    if (request.method==='POST' && new URL(request.url).pathname==='/shadow') {
      const state=await request.json();
      if (!Number.isSafeInteger(state.scheduled_ms)||!Number.isSafeInteger(state.checked_ms)||state.dispatch!==false) return new Response('Invalid receipt',{status:400});
      const sql=this.storage.sql;
      sql.exec('INSERT OR IGNORE INTO shadow_ticks VALUES (?, ?, ?)',state.scheduled_ms,state.checked_ms,state.state);
      sql.exec('DELETE FROM shadow_ticks WHERE scheduled < ?',state.checked_ms-8*WINDOW);
      const latest=await this.storage.get('latest-shadow');
      if (!latest || latest.scheduled_ms<=state.scheduled_ms) await this.storage.put('latest-shadow',state);
      return Response.json({mode:'shadow',dispatch:false});
    }
    return Response.json({mode:'disabled', dispatch:false});
  }
}

export async function inspectShadow(fetcher, now) {
  const url='https://api.github.com/repos/petrmalatnhl19/banger-nhl-live/actions/workflows/core43-starter-feed.yml/runs?branch=main&per_page=100';
  // Workers supports manual or follow, not Fetch's redirect:error.
  // A 3xx is non-ok below and is never followed.
  const response=await fetcher(url,{method:'GET',headers:{Accept:'application/vnd.github+json','User-Agent':'core43-shadow-watchdog'},redirect:'manual'});
  if (!response.ok) return {state:'history_unavailable',dispatch:false};
  const data=await response.json();
  if (!Array.isArray(data.workflow_runs)) return {state:'history_unavailable',dispatch:false};
  const rows=data.workflow_runs.filter(r=>r.head_branch==='main' && r.head_repository?.full_name==='petrmalatnhl19/banger-nhl-live');
  const active=rows.some(r=>r.status!=='completed');
  const latest=rows.filter(r=>r.status==='completed' && r.conclusion==='success').map(r=>Date.parse(r.updated_at)).filter(t=>Number.isFinite(t)&&t<=now).sort((a,b)=>b-a)[0];
  return {state:active?'active_or_queued':latest===undefined?'no_success':now-latest>1800000?'stale':'recent_success',
    last_success_at:latest===undefined?null:new Date(latest).toISOString(),dispatch:false,mode:'shadow'};
}

export default {
  async fetch() { return new Response('Not found', {status:404}); },
  async scheduled(event, env) {
    // No production path exists. Even an accidental cron cannot dispatch.
    if (env.MODE !== 'shadow') return;
    const ledger=env.LEDGER.get(env.LEDGER.idFromName('core43-isolated'));
    const checked=Date.now();
    let report;
    try {report=await inspectShadow(fetch,checked)} catch {report={state:'history_unavailable',dispatch:false};}
    const receipt={...report,scheduled_ms:event.scheduledTime,checked_ms:checked,dispatch:false};
    const saved=await ledger.fetch('https://internal.invalid/shadow',{method:'POST',body:JSON.stringify(receipt)});
    if(!saved.ok) throw Error('shadow_receipt_not_saved');
    console.log(JSON.stringify({kind:'core43_shadow_tick',...receipt}));
  }
};
