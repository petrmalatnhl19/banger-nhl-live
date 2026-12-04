// Fixed projection, read-only handler. No caller-supplied SQL, URL or filters.
const response=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const clock=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
async function equalSecret(a,b){
 if(typeof a!=='string'||typeof b!=='string'||b.length<43||a.length>256)return false;
 const enc=new TextEncoder();
 const [x,y]=await Promise.all([crypto.subtle.digest('SHA-256',enc.encode(a)),crypto.subtle.digest('SHA-256',enc.encode(b))]);
 let mismatch=0;const p=new Uint8Array(x),q=new Uint8Array(y);
 for(let i=0;i<p.length;i++)mismatch|=p[i]^q[i];
 return mismatch===0;
}
export async function handleFreshness(request,{secret,read,now=Date.now}={}){
 if(request.method!=='GET')return response({error:'method_not_allowed'},405);
 if(!secret||typeof read!=='function')return response({error:'unavailable'},503);
 if(!await equalSecret(request.headers.get('x-core43-observer-token'),secret))return response({error:'unauthorized'},401);
 try{
  const rows=await read();
  if(!Array.isArray(rows)||rows.length!==1)return response({error:'invalid_observation'},503);
  const r=rows[0], observed=clock(r.latest_snapshot),source=clock(r.latest_source_snapshot),checked=now();
  if(!Number.isSafeInteger(checked)||!observed||!source||Date.parse(source)>Date.parse(observed)||Date.parse(observed)>checked||!Number.isSafeInteger(r.snapshot_count)||r.snapshot_count<1)return response({error:'invalid_observation'},503);
  return response({version:1,checked_ms:checked,latest_snapshot:observed,latest_source_snapshot:source,snapshot_count:r.snapshot_count,import_current:null,evidence_trusted:false});
 }catch{return response({error:'unavailable'},503);}
}
