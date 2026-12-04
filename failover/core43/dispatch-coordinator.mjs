// Isolated coordinator. Not imported by deployed Worker.
// Attempts remain blocked until independently verified terminal execution.
import {classify,validateDecisionTime} from './controlled-simulation.mjs';
import {dispatchStarter} from './github-dispatch.mjs';
const TERMINAL=['completed_no_valid_reports','completed_submission_acknowledged'];
export const DEFAULT_POLICY=Object.freeze({cooldownMs:1800000,windowMs:86400000,maxAttempts:2});
export function initDispatchLedger(sql){
 sql.exec('CREATE TABLE IF NOT EXISTS dispatch_attempts (id TEXT PRIMARY KEY, created INTEGER NOT NULL, outcome TEXT NOT NULL)');
 sql.exec('CREATE TABLE IF NOT EXISTS dispatch_audit (attempt_id TEXT NOT NULL, at_ms INTEGER NOT NULL, state TEXT NOT NULL, detail TEXT NOT NULL)');
}
export async function coordinateDispatch(storage,observation,{enabled=false,token,fetcher,now=Date.now(),policy=DEFAULT_POLICY}={}){
 if(enabled!==true)return {state:'disabled'};
 if(typeof token!=='string'||!token.trim()||typeof fetcher!=='function')return {state:'configuration'};
 const reason=classify(observation);
 if(reason!=='candidate')return {state:reason};
 const timing=validateDecisionTime(observation,now);
 if(timing!=='candidate')return {state:timing};
 const id=observation.id;
 if(typeof id!=='string'||!/^\d{1,20}$/.test(id))return {state:'invalid_event'};
 if(!Number.isSafeInteger(policy?.cooldownMs)||policy.cooldownMs<1800000||!Number.isSafeInteger(policy.windowMs)||policy.windowMs<86400000||!Number.isSafeInteger(policy.maxAttempts)||policy.maxAttempts<1||policy.maxAttempts>2)return {state:'invalid_policy'};
 const reserved=storage.transactionSync(()=>{
  const sql=storage.sql;
  const all=[...sql.exec('SELECT id, created, outcome FROM dispatch_attempts ORDER BY created DESC')];
  if(all.some(a=>a.id===id))return 'duplicate';
  if(all.some(a=>!TERMINAL.includes(a.outcome)))return 'unresolved_previous_attempt';
  if(all.some(a=>a.created>now))return 'clock_reversed';
  if(all.filter(a=>a.created>=now-policy.windowMs).length>=policy.maxAttempts)return 'limit';
  if(all.length){const final=[...sql.exec('SELECT at_ms FROM dispatch_audit WHERE attempt_id = ? AND state = ? ORDER BY at_ms DESC LIMIT 1',all[0].id,all[0].outcome)][0];if(!final||final.at_ms>now)return 'unverified_terminal';if(now-final.at_ms<policy.cooldownMs)return 'cooldown';}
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
