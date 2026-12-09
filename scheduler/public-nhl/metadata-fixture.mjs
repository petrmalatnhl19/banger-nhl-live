// Deterministic isolated fixtures, never production metadata.
import {IMPORTS,JOBS} from './policy.mjs';
import {metadataPath} from './worker.mjs';
export function metadataFixture(stamps) {
  const directory=[],payloads={};
  IMPORTS.forEach((key,i)=>{
    const source=JOBS[key].path,meta=metadataPath(source);
    const sha=(i+1).toString(16).repeat(40);
    const record={version:1,path:source,blobSha:sha,timestamp:stamps[key]};
    directory.push({path:source,type:'file',sha,size:100000},
      {path:meta,type:'file',sha:(i+4).toString(16).repeat(40),size:JSON.stringify(record).length});
    payloads[source]={[JOBS[key].field]:stamps[key]};
    payloads[meta]=record;
  });
  return {directory,payloads};
}
