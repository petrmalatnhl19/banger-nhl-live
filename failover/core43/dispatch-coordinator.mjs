// Isolated coordinator. Not imported by deployed Worker.
// All reservations, including accepted requests, remain unresolved until
// independently correlated completion evidence is implemented.
import {classify,validateDecisionTime} from './controlled-simulation.mjs';
import {dispatchStarter} from './github-dispatch.mjs';
export function initDispatchLedger(sql){
 sql.exec('CREATE TABLE IF NOT EXISTS dispatch_attempts (id TEXT PRIMARY KEY, created INTEGER NOT NULL, outcome TEXT NOT NULL)');
}
export async function coordinateDispatch(storage,observation,{enabled=false,token,fetcher,now=Date.now()}={}){
 if(enabled!==true)return {state:'disabled'};
 if(typeof token!=='string'||!token.trim()||typeof fetcher!=='function')return {state:'configuration'};
 const reason=classify(observation);
 if(reason!=='candidate')return {state:reason};
 const timing=validateDecisionTime(observation,now);
 if(timing!=='candidate')return {state:timing};
 const id=observation.id;
 if(typeof id!=='string'||!/^\d{1,20}$/.test(id))return {state:'invalid_event'};
 const reserved=storage.transactionSync(()=>{
  const sql=storage.sql;
  if([...sql.exec('SELECT id FROM dispatch_attempts LIMIT 1')].length)return false;
  sql.exec('INSERT INTO dispatch_attempts VALUES (?, ?, ?)',id,now,'reserved');
  return true;
 });
 if(!reserved)return {state:'unresolved_previous_attempt'};
 const result=await dispatchStarter(fetcher,{enabled,token,reservation:{id,state:'reserved'}});
 const outcome=result.state==='accepted'?'accepted':'uncertain';
 storage.sql.exec('UPDATE dispatch_attempts SET outcome = ? WHERE id = ?',outcome,id);
 return {state:outcome,id};
}
