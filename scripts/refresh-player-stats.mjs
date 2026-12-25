import {mkdir,writeFile,rename} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const BASE='https://api.nhle.com/stats/rest/en/';
const num=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
export const seasonId=now=>{const y=now.getUTCFullYear()-(now.getUTCMonth()<6?1:0);return Number(String(y)+String(y+1))};
const index=rows=>new Map(rows.map(p=>[p.playerId,p]));
const country=p=>typeof p?.birthCountryCode==='string'?p.birthCountryCode:typeof p?.birthCountry==='string'?p.birthCountry:null;
const team=p=>typeof p.teamAbbrevs==='string'?p.teamAbbrevs:'';
function verifyRows(rows,kind){
 if(!rows.length||rows.some(p=>!Number.isInteger(p.playerId))||index(rows).size!==rows.length)throw Error('Invalid or duplicate '+kind+' IDs');
}
export function normalize(summary,realtime,bios,goalies,goalieBios,season,now=new Date()){
 for(const [name,rows] of Object.entries({summary,realtime,bios,goalies,goalieBios}))verifyRows(rows,name);
 const real=index(realtime),bio=index(bios),gb=index(goalieBios);
 const skaters=summary.map(p=>{
  const q=real.get(p.playerId),b=bio.get(p.playerId);
  return {id:p.playerId,name:p.skaterFullName,team:team(p),country:country(b),position:['C','L','R','D','LW','RW','F'].includes(p.positionCode)?p.positionCode:null,gamesPlayed:num(p.gamesPlayed),points:num(p.points),goals:num(p.goals),assists:num(p.assists),timeOnIcePerGame:num(p.timeOnIcePerGame),shots:num(p.shots),hits:num(q?.hits),blockedShots:num(q?.blockedShots),plusMinus:num(p.plusMinus)};
 });
 const g=goalies.map(p=>({id:p.playerId,name:p.goalieFullName,team:team(p),country:country(gb.get(p.playerId)),gamesPlayed:num(p.gamesPlayed),wins:num(p.wins),savePctg:num(p.savePct),goalsAgainstAverage:num(p.goalsAgainstAverage),shutouts:num(p.shutouts)}));
 if([...skaters,...g].some(p=>!p.name||!p.team||!p.country||!Number.isFinite(p.gamesPlayed)))throw Error('Incomplete name/team/birth country/games data');
 if(skaters.some(p=>['points','goals','assists','shots','timeOnIcePerGame','hits','blockedShots'].some(k=>p[k]===null)))throw Error('Incomplete skater statistics');
 return {season,updatedAt:now.toISOString(),countryDefinition:'birthCountry',skaters,goalies:g};
}
// Respect upstream throttling; bound retries and wait time.
export async function fetchReportPage(fetcher,url,sleep=ms=>new Promise(r=>setTimeout(r,ms))){
 for(let attempt=0;attempt<3;attempt++){
  const response=await fetcher(url,{signal:AbortSignal.timeout(20000),headers:{Accept:'application/json'}});
  if(![429,502,503,504].includes(response.status)||attempt===2)return response;
  const raw=response.headers.get('retry-after');
  const seconds=raw===null?NaN:Number(raw);
  const delay=raw===null?1000*2**attempt:Number.isFinite(seconds)?Math.max(0,seconds*1000):Math.max(0,Date.parse(raw)-Date.now());
  if(!Number.isFinite(delay)||delay>30000)return response;
  await response.body?.cancel();
  await sleep(delay);
 }
}
export async function collect(fetcher=fetch,now=new Date()){
 const season=seasonId(now);
 async function report(path){
  const all=[];let total=null;
  for(let start=0;start<3000;){
   const q=new URLSearchParams({isAggregate:'false',isGame:'false',start:String(start),limit:'200',sort:JSON.stringify([{property:'playerId',direction:'ASC'}]),cayenneExp:'seasonId='+season+' and gameTypeId=2',factCayenneExp:'gamesPlayed>=1'});
   const response=await fetchReportPage(fetcher,BASE+path+'?'+q);
   if(!response.ok){
    let detail='';
    try {
     const reader=response.body?.getReader();
     if(reader){
      try {
       const {value}=await reader.read();
       detail=new TextDecoder().decode(value?.subarray(0,1024)).replace(/[\x00-\x1f\x7f]/g,' ').replace(/::/g,': :');
      } finally { await reader.cancel().catch(()=>{}); }
     }
    } catch { detail='response body unavailable'; }
    throw Error(path+' HTTP '+response.status+' season='+season+' start='+start+' limit=200'+(detail?' detail='+detail:''));
   }
   const p=await response.json();
   if(!Array.isArray(p.data)||!Number.isInteger(p.total)||p.total<=0||p.total>3000||total!==null&&p.total!==total)throw Error('Invalid page '+path);
   total=p.total;all.push(...p.data);start+=p.data.length;
   if(start===total)return all;
   if(!p.data.length||start>total)throw Error('Incomplete pagination '+path);
  }
  throw Error('Pagination limit '+path);
 }
 const rows=[];
 for(const path of ['skater/summary','skater/realtime','skater/bios','goalie/summary','goalie/bios'])rows.push(await report(path));
 return normalize(...rows,season,now);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const d=await collect();
 await mkdir('data',{recursive:true});await writeFile('data/player-stats.json.tmp',JSON.stringify(d));await rename('data/player-stats.json.tmp','data/player-stats.json');
 console.log('Season '+d.season+': '+d.skaters.length+' skaters, '+d.goalies.length+' goalies');
}
