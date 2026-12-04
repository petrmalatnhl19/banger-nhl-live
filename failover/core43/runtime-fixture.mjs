// Test-only entrypoint. Never referenced by wrangler.toml.
import worker,{Ledger,reserve} from './worker.mjs';
import {decodeReceiptZip} from './receipt-zip.mjs';
import {runControlledTick} from './controlled-tick.mjs';
export class TestLedger extends Ledger {
  async fetch(request){
    const path=new URL(request.url).pathname;
    if(path==='/test-controlled-tick'){
      const {now}=await request.json();
      return Response.json(await runControlledTick(this.storage,this.env,fetch,now,()=>now));
    }
    if(path==='/test-receipt-decoder'){
      const encoded=await request.text();
      try{return Response.json(await decodeReceiptZip(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))));}catch{return new Response('invalid receipt',{status:400});}
    }
    if(path==='/test-report')return Response.json(await this.storage.get('latest-shadow') ?? null);
    if(path==='/test-ticks')return Response.json([...this.storage.sql.exec('SELECT * FROM shadow_ticks ORDER BY scheduled')]);
    if(path==='/test-diagnostics')return Response.json([...this.storage.sql.exec('SELECT * FROM shadow_diagnostics ORDER BY slot')].map(row=>({slot:row.slot,receipt:JSON.parse(row.receipt)})));
    if(path==='/test-reserve'){
      const {event,now,enabled}=await request.json();
      return Response.json(reserve(this.storage,event,now,enabled));
    }
    return super.fetch(request);
  }
}
export default {...worker,async scheduled(event,env,ctx){try{return await worker.scheduled(event,env,ctx)}catch(error){console.error('runtime fixture scheduled error',error.stack);throw error}}};
