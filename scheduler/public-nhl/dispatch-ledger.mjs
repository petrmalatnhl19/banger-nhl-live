// Persistent single-dispatch ledger for a dedicated SQLite-backed Durable Object.
// Not bound to the shadow Worker. All state changes are synchronous transactions.
import {JOBS,REPO,validSHA} from './policy.mjs';

const KEY='public-nhl-dispatch-ledger-v1';
const COOLDOWN=10*60_000;
const MINUTE=60_000;
const terminal=new Set(['success','failure','cancelled','timed_out','action_required','neutral','skipped','stale','startup_failure']);
const positive=x=>Number.isSafeInteger(x)&&x>0;
const clock=x=>Number.isSafeInteger(x)&&x>=0;
const validReservation=r=>r&&typeof r.action==='string'&&Object.hasOwn(JOBS,r.action)&&validSHA(r.main)&&clock(r.requestedAt);
const same=(a,b)=>a&&b&&a.action===b.action&&a.main===b.main&&a.requestedAt===b.requestedAt;
function readState(sql){
  const row=sql.exec('SELECT payload FROM public_dispatch_state WHERE id = ?',KEY).toArray()[0];
  return row?JSON.parse(row.payload):{version:1,current:null,lastClosedAt:null};
}
function writeState(sql,state){
  sql.exec('INSERT INTO public_dispatch_state (id,payload) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload',KEY,JSON.stringify(state));
}
export class DispatchLedger {
  constructor(storage){
    this.storage=storage;
    storage.sql.exec('CREATE TABLE IF NOT EXISTS public_dispatch_state (id TEXT PRIMARY KEY, payload TEXT NOT NULL)');
    storage.sql.exec('CREATE TABLE IF NOT EXISTS public_dispatch_history (run_id INTEGER PRIMARY KEY, payload TEXT NOT NULL)');
  }
  getState(){return readState(this.storage.sql);}
  reserve(r){
    if(!validReservation(r))return false;
    return this.storage.transactionSync(()=>{
      const s=this.getState();
      if(s.version!==1||s.current!==null||
         (s.lastClosedAt!==null&&(!clock(s.lastClosedAt)||r.requestedAt-s.lastClosedAt<COOLDOWN)))return false;
      writeState(this.storage.sql,{...s,current:{action:r.action,main:r.main,requestedAt:r.requestedAt,status:'reserved'}});
      return true;
    });
  }
  acknowledge(r){
    if(!validReservation(r)||!positive(r.runId)||r.status!=='acknowledged')return false;
    return this.storage.transactionSync(()=>{
      const s=this.getState(),current=s.current;
      if(s.version!==1||!same(current,r)||current.status!=='reserved')return false;
      if(this.storage.sql.exec('SELECT run_id FROM public_dispatch_history WHERE run_id = ?',r.runId).toArray().length)return false;
      writeState(this.storage.sql,{...s,current:{...current,status:'acknowledged',runId:r.runId}});
      return true;
    });
  }
  // Release only upon independently fetched exact run evidence. No operator
  // clear/expiry/retry API exists. Uncertain reservations remain locked.
  reconcile(run,actorId,now){
    if(!positive(actorId)||!clock(now))return {status:'blocked',reason:'invalid_reconciliation_context'};
    return this.storage.transactionSync(()=>{
      const s=this.getState(),c=s.current;
      if(s.version!==1||!c||c.status!=='acknowledged'||!positive(c.runId))
        return {status:'blocked',reason:'missing_acknowledged_reservation'};
      const created=Date.parse(run?.created_at),updated=Date.parse(run?.updated_at);
      if(run?.id!==c.runId||run.repository?.full_name!==REPO||run.head_repository?.full_name!==REPO||
         run.event!=='workflow_dispatch'||run.head_branch!=='main'||run.head_sha!==c.main||
         !['','@main','@refs/heads/main'].some(suffix=>run.path==='.github/workflows/'+JOBS[c.action].file+suffix)||run.actor?.id!==actorId||
         run.triggering_actor?.id!==actorId||run.run_attempt!==1||
         !Number.isFinite(created)||created<c.requestedAt-2*MINUTE||created>now+2*MINUTE||
         !Number.isFinite(updated)||updated<created||updated>now+2*MINUTE)
        return {status:'blocked',reason:'run_identity_mismatch'};
      if(run.status!=='completed')return {status:'blocked',reason:'run_not_terminal'};
      if(!terminal.has(run.conclusion))return {status:'blocked',reason:'unknown_conclusion'};
      const receipt={...c,status:'closed',conclusion:run.conclusion,closedAt:now};
      this.storage.sql.exec('INSERT INTO public_dispatch_history (run_id,payload) VALUES (?,?)',c.runId,JSON.stringify(receipt));
      writeState(this.storage.sql,{version:1,current:null,lastClosedAt:now});
      // This means execution ended, not that data was published.
      return {status:'closed',runId:c.runId,conclusion:run.conclusion};
    });
  }
}
