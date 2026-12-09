// Test-only diagnostic entrypoint. Never selected by wrangler.toml.
// Only Miniflare fixture credentials and intercepted network are allowed here.
import worker,{integratedTick,PublicNHLCoordinator} from './integrated-worker.mjs';
import {API,createReader} from './worker.mjs';
export {PublicNHLCoordinator};
export default {
  async fetch(request,env){
    if(new URL(request.url).pathname!=='/test-runtime-probe')return worker.fetch(request,env);
    if(env.GITHUB_READ_TOKEN!=='read-fixture')return new Response('Not found',{status:404});
    const result={timeoutType:typeof AbortSignal.timeout,fetchType:typeof globalThis.fetch};
    try {
      const response=await globalThis.fetch(API+'/branches/main',{method:'GET',redirect:'manual',
        headers:{Authorization:'Bearer read-fixture'}});
      result.directStatus=response.status;
      await response.text();
    }catch(error){result.directError=String(error?.stack||error);}
    try {result.reader=await createReader(env.GITHUB_READ_TOKEN)('/branches/main');}
    catch(error){result.readerError=String(error?.stack||error);}
    return Response.json(result);
  },
  async scheduled(event,env,ctx){
    if(env.MODE!=='disabled'&&env.GITHUB_READ_TOKEN!=='read-fixture')throw new Error('test_fixture_only');
    try{return await integratedTick(env,event.scheduledTime);}
    catch(error){
      console.error('ISOLATED_PUBLIC_NHL_RUNTIME_EXCEPTION',String(error?.stack||error));
      throw error;
    }
  }
};
