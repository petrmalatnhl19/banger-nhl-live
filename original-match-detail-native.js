/* Opt-in native host preview. The normal match-center route is unchanged. */
(function(){
'use strict';
if(new URLSearchParams(location.search).get('gameCenter')!=='original')return;
let pending=null,instance=null,modal=null,openSequence=0;
const loadedAssets=new Set();
const styles=['original-match-detail-native.css','original-match-detail-compact.css','original-match-detail-tabs.css','original-match-detail-lineups-stats.css','original-match-detail-broadcast.css'];
const scripts=['original-match-detail-helpers.js','original-match-detail-navigation.js','game-lineups.js','video/live-highlights.js','video/game-recaps.js','video/goal-video-map.js','video/live-refresh.js','shot-map.js','commentary-facts.js','voice/android-commentary.js','banger-voice.js','original-match-detail.js','original-match-detail-controls.js'];
function loadAsset(path,css=false){
 if(loadedAssets.has(path))return Promise.resolve();
 return new Promise((resolve,reject)=>{
  const node=document.createElement(css?'link':'script');
  node.onload=()=>{loadedAssets.add(path);resolve()};node.onerror=()=>{node.remove();reject(Error('Nelze načíst '+path))};
  if(css){node.rel='stylesheet';node.href=path+'?v=game-center-01d';document.head.append(node)}
  else{node.src=path+'?v=game-center-01d';document.head.append(node)}
 });
}
async function initialize(){
 if(instance)return instance;
 if(!pending)pending=(async()=>{
  for(const path of styles)await loadAsset(path,true);
  if(!modal){modal=document.createElement('div');modal.id='liveArena';modal.className='arena hidden';modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-label','Detail zápasu');
  const panel=document.createElement('div');panel.id='arenaBody';panel.className='arenacard';modal.append(panel);document.body.append(modal);}
  for(const path of scripts)await loadAsset(path);
  const navigation=createBangerDetailNavigation({history,location,getTab:()=>location.hash.slice(1)||'home',isRestoring:()=>false,isHidden:()=>modal.classList.contains('hidden')});
  instance=createBangerOriginalMatchDetail({$:id=>document.getElementById(id),...createBangerDetailPresentationHelpers(),teamLogo,get:(...args)=>get(...args),bangerDetailNavigation:navigation,document,window,location});
  window.addEventListener('popstate',()=>{if(!modal.classList.contains('hidden')&&!history.state?.bangerModal)instance.closeArena(true)});
  return instance;
 })().catch(error=>{pending=null;throw error});
 return pending;
}
window.BangerNativeOriginalDetail=Object.freeze({
 async open(id){
  const sequence=++openSequence;
  let host;
  try{host=await initialize()}catch(error){if(sequence===openSequence)throw error;return}
  if(sequence!==openSequence)return;
  // The legacy implementation writes its trigger label; never mutate the native match card.
  const trigger=document.createElement('button');trigger.className='dash-game';
  return host.detail(id,trigger);
 }
});
})();
