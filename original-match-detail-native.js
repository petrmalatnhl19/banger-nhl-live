/* Native host for the shared original match detail. */
(function(){
'use strict';
let pending=null,instance=null,modal=null,openSequence=0;
const loadedAssets=new Set();
const styles=['original-match-detail-native.css','original-match-detail-compact.css','original-match-detail-tabs.css','original-match-detail-lineups-stats.css','original-match-detail-broadcast.css'];
const scripts=['original-match-detail-helpers.js','original-match-detail-navigation.js','game-lineups.js','video/live-highlights.js','video/game-recaps.js','video/goal-video-map.js','video/live-refresh.js','shot-map.js','commentary-facts.js','voice/android-commentary.js','banger-voice.js','original-match-detail.js','original-match-detail-controls.js'];
function loadAsset(path,css=false){
 if(loadedAssets.has(path))return Promise.resolve();
 return new Promise((resolve,reject)=>{
  const node=document.createElement(css?'link':'script');
  node.onload=()=>{loadedAssets.add(path);resolve()};node.onerror=()=>{node.remove();reject(Error('Nelze načíst '+path))};
  if(css){node.rel='stylesheet';node.href=path+'?v='+(path==='original-match-detail-native.css'?'game-center-projections-10':'game-center-01e');document.head.append(node)}
  else{node.src=path+'?v='+(path==='original-match-detail.js'?'game-center-projections-10':path==='game-lineups.js'?'game-center-lineups-09':'game-center-01e');document.head.append(node)}
 });
}
async function initialize(){
 if(instance)return instance;
 if(!pending)pending=(async()=>{
  // Create the hidden host before loading assets; a failed load remains retryable.
  if(!modal){modal=document.createElement('div');modal.id='liveArena';modal.className='arena hidden';modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-label','Detail zápasu');
  const panel=document.createElement('div');panel.id='arenaBody';panel.className='arenacard';modal.append(panel);document.body.append(modal);}
  // These modules register independent factories, helpers or listeners. None calls
  // another module during evaluation; the detail factory runs only after all settle.
  // Wait for every request even on failure so a retry never duplicates a pending asset.
  const results=await Promise.allSettled([
   ...styles.map(path=>loadAsset(path,true)),
   ...scripts.map(path=>loadAsset(path))
  ]);
  const failed=results.find(result=>result.status==='rejected');
  if(failed)throw failed.reason;
  const navigation=createBangerDetailNavigation({history,location,getTab:()=>location.hash.slice(1)||'home',isRestoring:()=>false,isHidden:()=>modal.classList.contains('hidden')});
  instance=createBangerOriginalMatchDetail({$:id=>document.getElementById(id),...createBangerDetailPresentationHelpers(),teamLogo,get:getOriginalDetailData,bangerDetailNavigation:navigation,document,window,location});
  window.addEventListener('popstate',()=>{if(!modal.classList.contains('hidden')&&!history.state?.bangerModal)instance.closeArena(true)});
  return instance;
 })().catch(error=>{pending=null;throw error});
 return pending;
}
async function getOriginalDetailData(url,...args){
 const landing=/\/gamecenter\/(\d+)\/landing$/.exec(url);
 if(!landing)return get(url,...args);
 if(localDataOnly)return await readPublishedLanding(landing[1])??get(url,...args);
 try{return await get(url,...args)}catch(error){
  const published=await readPublishedLanding(landing[1]);
  if(published)return published;
  throw error;
 }
}

async function readPublishedLanding(id){
 for(const [gameDate,games] of Object.entries(snapshot?.scores||{})){
  const game=games.find(entry=>String(entry.id)===id);
  if(!game)continue;
  const published=(!playing(game)&&!settled(game))?null:await readPublishedData('data/games/'+id+'.json',entry=>
   String(entry?.id)===id&&entry.away?.abbrev===game.awayTeam.abbrev&&
   entry.home?.abbrev===game.homeTeam.abbrev&&Number.isFinite(Date.parse(entry.updatedAt))&&
   (!settled(game)||settled({gameState:entry.state}))
  ).then(result=>result.data).catch(()=>null);
  const scoring=new Map();
  const penalties=new Map();
  for(const event of Array.isArray(published?.events)?published.events:[]){
   if(!Number.isInteger(event.period)||event.period<1)continue;
   const periodDescriptor={number:event.period,periodType:event.periodType};
   if(event.type==='goal'){
    if(!scoring.has(event.period))scoring.set(event.period,{periodDescriptor,goals:[]});
    scoring.get(event.period).goals.push({name:event.player,teamAbbrev:event.team,timeInPeriod:event.time,
     awayScore:event.awayScore,homeScore:event.homeScore,assists:Array.isArray(event.assists)?event.assists.map(name=>({name})):undefined});
   }
   if(event.type==='penalty'){
    if(!penalties.has(event.period))penalties.set(event.period,{periodDescriptor,penalties:[]});
    penalties.get(event.period).penalties.push({name:event.player,teamAbbrev:event.team,
     timeInPeriod:event.time,descKey:event.reason,duration:event.duration});
   }
  }
  return {...game,gameDate:game.gameDate||gameDate,publishedSnapshot:true,
   summary:published?{scoring:[...scoring.values()],penalties:[...penalties.values()]}:game.summary,
   gameState:published?.state||game.gameState,
   periodDescriptor:game.periodDescriptor??(published?.period==null?undefined:{number:published.period}),
   clock:published?.clock?{timeRemaining:published.clock}:game.clock,
   awayTeam:{...game.awayTeam,...published?.away},homeTeam:{...game.homeTeam,...published?.home}};
 }
 return null;
}

async function openMatch(id,source){
 document.getElementById('native-match-open-error')?.remove();
 try{return await window.BangerNativeOriginalDetail.open(id)}catch(error){
  console.error('Original match detail initialization failed',error);
  if(source?.isConnected){
   const notice=document.createElement('p');
   notice.id='native-match-open-error';
   notice.setAttribute('role','alert');
   notice.textContent='Detail zápasu se nepodařilo načíst. Zkuste zápas otevřít znovu.';
   source.insertAdjacentElement('afterend',notice);
  }
 }
}
window.openMatch=openMatch;
document.addEventListener('click',event=>{
 const card=event.target.closest('[data-match-id]');
 if(!card)return;
 event.preventDefault();
 openMatch(card.dataset.matchId,card);
});

window.BangerNativeOriginalDetail=Object.freeze({
 async open(id){
  const sequence=++openSequence;
  const route=location.hash;
  let host;
  try{host=await initialize()}catch(error){if(sequence===openSequence)throw error;return}
  if(sequence!==openSequence||route!==location.hash)return;
  // The legacy implementation writes its trigger label; never mutate the native match card.
  const trigger=document.createElement('button');trigger.className='dash-game';
  return host.detail(id,trigger);
 }
});
})();
