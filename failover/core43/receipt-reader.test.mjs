import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findReceiptArtifact} from './receipt-reader.mjs';
const config={token:'fixture',runId:'456',runAttempt:'1'};
const artifact={id:123,name:'core43-dispatch-receipt-456-1',expired:false,workflow_run:{id:456},digest:'sha256:'+'a'.repeat(64)};
const mock=(artifacts,total_count=artifacts.length)=>async()=>new Response(JSON.stringify({artifacts,total_count}));
test('matching metadata does not prove receipt contents',async()=>{
 const r=await findReceiptArtifact(mock([artifact]),config);assert.equal(r.ok,true);assert.equal(r.verified,false);
});
test('incomplete and ambiguous history blocks',async()=>{
 assert.equal((await findReceiptArtifact(mock([artifact],2),config)).reason,'incomplete_history');
 assert.equal((await findReceiptArtifact(mock([artifact,artifact]),config)).reason,'missing_or_ambiguous_receipt');
});
test('expired or wrong run metadata blocks',async()=>{
 for(const a of [{...artifact,expired:true},{...artifact,workflow_run:{id:999}}])assert.equal((await findReceiptArtifact(mock([a]),config)).reason,'invalid_metadata');
});
