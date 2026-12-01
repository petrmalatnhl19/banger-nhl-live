import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {init,reserve,simulate,COOLDOWN,WINDOW,inspectShadow} from './worker.mjs';

function db(path=':memory:') {
  const conn=new DatabaseSync(path);
  const storage={sql:{exec(q,...args){const s=conn.prepare(q);return /^SELECT/i.test(q)?s.all(...args):(s.run(...args),[])}},transactionSync(fn){conn.exec('BEGIN IMMEDIATE');try{const r=fn();conn.exec('COMMIT');return r}catch(e){conn.exec('ROLLBACK');throw e}}};
  init(storage.sql);return {storage,close:()=>conn.close()};
}
const event={id:'1',trusted:true,complete:true,active:false,stale:true};
const NOW=100000000;
test('default disabled',()=>{const {storage,close}=db();assert.equal(reserve(storage,event,NOW,false),'disabled');close()});
test('untrusted incomplete active fresh all blocked',()=>{const {storage,close}=db();for(const change of [{trusted:false},{complete:false},{active:true},{stale:false}])assert.equal(reserve(storage,{...event,...change},NOW,true),'blocked');close()});
test('duplicate cooldown and rolling limit',()=>{const {storage,close}=db();assert.equal(reserve(storage,event,NOW,true),'reserved');assert.equal(reserve(storage,event,NOW,true),'duplicate');assert.equal(reserve(storage,{...event,id:'2'},NOW+1,true),'cooldown');assert.equal(reserve(storage,{...event,id:'2'},NOW+COOLDOWN,true),'reserved');assert.equal(reserve(storage,{...event,id:'3'},NOW+2*COOLDOWN,true),'limit');assert.equal(reserve(storage,{...event,id:'3'},NOW+WINDOW+COOLDOWN,true),'reserved');close()});
test('persistence across restart and uncertain outcome',async()=>{const dir=mkdtempSync(join(tmpdir(),'core43-ledger-'));try{const path=join(dir,'ledger.sqlite');let a=db(path);assert.equal(await simulate(a.storage,event,NOW,true,async()=>{throw Error('timeout')}),'uncertain');a.close();a=db(path);assert.equal(reserve(a.storage,event,NOW+COOLDOWN,true),'duplicate');assert.equal([...a.storage.sql.exec('SELECT outcome FROM attempts')][0].outcome,'uncertain');a.close()}finally{rmSync(dir,{recursive:true})}});
test('concurrent events only one simulated adapter call',async()=>{const {storage,close}=db();let calls=0;const adapter=async()=>{calls++};const result=await Promise.all([simulate(storage,event,NOW,true,adapter),simulate(storage,event,NOW,true,adapter)]);assert.deepEqual(result.sort(),['duplicate','simulated_success']);assert.equal(calls,1);close()});
test('shadow uses only GET and excludes fork runs',async()=>{const r=await inspectShadow(async(url,opts)=>{assert.equal(opts.method,'GET');assert.match(url,/core43-starter-feed/);return {ok:true,json:async()=>({workflow_runs:[{head_branch:'main',head_repository:{full_name:'other/repo'},status:'in_progress'}]})}},NOW);assert.equal(r.state,'no_success');assert.equal(r.dispatch,false)});
