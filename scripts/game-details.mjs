import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const API='https://api-web.nhle.com/v1/gamecenter/';
const name=v=>typeof v==='string'?v:v?.default||'';
const num=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const actual=new Set(['LIVE','CRIT','FINAL','OFF']);
const eventTypes=new Set(['goal','shot-on-goal','penalty','period-start','period-end','game-end']);
export function normalize(game,box,play,now=new Date()){
 if(box.id!==game.id||play.id!==game.id||!actual.has(box.gameState))throw Error('Mismatched or unplayed game');
 const spots=new Map((play.rosterSpots||[]).map(p=>[p.playerId,p]));
 const player=id=>{const p=spots.get(id);return p?[name(p.firstName),name(p.lastName)].filter(Boolean).join(' '):null};
 const teamMap=new Map([[play.awayTeam?.id,game.awayTeam.abbrev],[play.homeTeam?.id,game.homeTeam.abbrev]]);
 const events=(play.plays||[]).filter(p=>eventTypes.has(p.typeDescKey)).map(p=>{const d=p.details||{};return {type:p.typeDescKey,period:num(p.periodDescriptor?.number),periodType:p.periodDescriptor?.periodType||'',time:p.timeInPeriod||'',team:teamMap.get(d.eventOwnerTeamId)||null,player:player(d.scoringPlayerId??d.shootingPlayerId??d.committedByPlayerId),assists:[player(d.assist1PlayerId),player(d.assist2PlayerId)].filter(Boolean),duration:num(d.duration),reason:d.descKey||null,awayScore:num(d.awayScore),homeScore:num(d.homeScore)}});
 const stats=box.playerByGameStats||{};
 const side=(key,t)=>{const s=stats[key]||{};const groups={};for(const role of ['forwards','defense','goalies'])groups[role]=(s[role]||[]).map(p=>({name:name(p.name)||player(p.playerId)||'',number:num(p.sweaterNumber),position:p.position||''}));const skaters=[...(s.forwards||[]),...(s.defense||[])];const sum=k=>skaters.length&&skaters.every(p=>Number.isFinite(p[k]))?skaters.reduce((a,p)=>a+p[k],0):null;return {abbrev:t.abbrev,score:num(t.score),sog:num(t.sog),hits:sum('hits'),blocks:sum('blockedShots'),pim:sum('pim'),takeaways:sum('takeaways'),giveaways:sum('giveaways'),groups}};
 const away=side('awayTeam',box.awayTeam),home=side('homeTeam',box.homeTeam);
 return {id:game.id,updatedAt:now.toISOString(),state:box.gameState,period:num(box.periodDescriptor?.number),clock:box.clock?.timeRemaining||null,away,home,events};
}
export async function collectDetails(snapshot,fetcher=fetch){
 const games=Object.values(snapshot.scores).flat().filter(g=>actual.has(g.gameState));let written=0,failed=0;await mkdir('data/games',{recursive:true});
 const get=async (id,path)=>{const r=await fetcher(API+id+'/'+path,{signal:AbortSignal.timeout(20000),headers:{Accept:'application/json'}});if(!r.ok)throw Error('HTTP '+r.status);return r.json()};
 for(let i=0;i<games.length;i+=4)await Promise.all(games.slice(i,i+4).map(async g=>{const path='data/games/'+g.id+'.json';try{let previous=null;try{previous=JSON.parse(await readFile(path,'utf8'))}catch{}if(previous&&['OFF','FINAL'].includes(previous.state)&&['OFF','FINAL'].includes(g.gameState))return;const [box,play]=await Promise.all([get(g.id,'boxscore'),get(g.id,'play-by-play')]);const detail=normalize(g,box,play);await writeFile(path+'.tmp',JSON.stringify(detail));await rename(path+'.tmp',path);written++}catch(e){failed++;console.warn('Game '+g.id+': '+e.message)}}));return {written,failed};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const d=JSON.parse(await readFile('data/nhl.json','utf8'));const result=await collectDetails(d);console.log('Game details:',result);if(result.failed)process.exitCode=1}
