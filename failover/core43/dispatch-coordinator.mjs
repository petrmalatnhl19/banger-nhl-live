// Shared coordinator for the controlled watchdog policies.
// Attempts remain blocked until independently verified terminal execution.
import {classify,validateDecisionTime} from './controlled-simulation.mjs';
import {dispatchStarter} from './github-dispatch.mjs';
const TERMINAL=['completed_no_valid_reports','completed_submission_acknowledged'];
export const DEFAULT_POLICY=Object.freeze({cooldownMs:1800000,windowMs:86400000,maxAttempts:2});
export function initDispatchLedger(sql){
 sql.exec('CREATE TABLE IF NOT EXISTS dispatch_attempts (id TEXT PRIMARY KEY, created INTEGER NOT NULL, outcome TEXT NOT NULL)');
 sql.exec('CREATE TABLE IF NOT EXISTS dispatch_audit (attempt_id TEXT NOT NULL, at_ms INTEGER NOT NULL, state TEXT NOT NULL, detail TEXT NOT NULL)');
}
// Only the separately approved schedule-aware policy may use this fixed budget.
export const PREGAME_POLICY=Object.freeze({cooldownMs:480000,windowMs:86400000,maxAttempts:32});
export async function coordinateDispatch(storage,observation,{enabled=false,token,fetcher,now=Date.now(),policy=DEFAULT_POLICY,pregameEvidence}={}){
 if(enabled!==true)return {state:'disabled'};
 if(typeof token!=='string'||!token.trim()||typeof fetcher!=='function')return {state:'configuration'};
 const pregame=policy===PREGAME_POLICY;
 const reason=pregame&&pregameEvidence?.window_open===true&&pregameEvidence?.regular_execution_verified===true
  // In pregame mode this is a collection slot. A fresh, projection-only source
  // does not satisfy the slot. Keep all other trust and availability gates.
  ?classify(observation,{pregame:true})
  :pregame?'missing_pregame_evidence':classify(observation);
 if(reason!=='candidate')return {state:reason};
 const timing=validateDecisionTime(observation,now);
 if(timing!=='candidate')return {state:timing};
 const id=observation.id;
 if(typeof id!=='string'||!/^\d{1,20}$/.test(id))return {state:'invalid_event'};
 if(!pregame&&(!Number.isSafeInteger(policy?.cooldownMs)||policy.cooldownMs<1800000||!Number.isSafeInteger(policy.windowMs)||policy.windowMs<86400000||!Number.isSafeInteger(policy.maxAttempts)||policy.maxAttempts<1||policy.maxAttempts>2))return {state:'invalid_policy'};
 const reserved=storage.transactionSync(()=>{
  const sql=storage.sql;
  const all=[...sql.exec('SELECT id, created, outcome FROM dispatch_attempts ORDER BY created DESC')];
  if(all.some(a=>a.id===id))return 'duplicate';
  if(all.some(a=>!TERMINAL.includes(a.outcome)))return 'unresolved_previous_attempt';
  if(all.some(a=>a.created>now))return 'clock_reversed';
  if(all.filter(a=>a.created>=now-policy.windowMs).length>=policy.maxAttempts)return 'limit';
  if(all.length){
   const last=all[0];
   const final=[...sql.exec('SELECT at_ms FROM dispatch_audit WHERE attempt_id = ? AND state = ? ORDER BY at_ms DESC LIMIT 1',last.id,last.outcome)][0];
   if(!final||final.at_ms>now)return 'unverified_terminal';
   // A previous pregame attempt must be closed even when spacing is measured
   // from the reservation. Reconciliation time depends on cron cadence.
   if(now-(pregame?last.created:final.at_ms)<policy.cooldownMs)return 'cooldown';
  }
  sql.exec('INSERT INTO dispatch_attempts VALUES (?, ?, ?)',id,now,'reserved');
  sql.exec('INSERT INTO dispatch_audit VALUES (?, ?, ?, ?)',id,now,'reserved','{}');
  return 'reserved';
 });
 if(reserved!=='reserved')return {state:reserved};
 const result=await dispatchStarter(fetcher,{enabled,token,reservation:{id,state:'reserved'}});
 const outcome=result.state==='accepted'?'accepted':'uncertain';
 storage.transactionSync(()=>{
  const row=[...storage.sql.exec('SELECT outcome FROM dispatch_attempts WHERE id = ?',id)][0];
  if(row?.outcome!=='reserved')return;
  storage.sql.exec('UPDATE dispatch_attempts SET outcome = ? WHERE id = ?',outcome,id);
  storage.sql.exec('INSERT INTO dispatch_audit VALUES (?, ?, ?, ?)',id,Date.now(),outcome,'{}');
 });
 return {state:outcome,id};
}
