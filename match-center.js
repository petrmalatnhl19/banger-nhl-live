/* Observed NHL match data only. */
const mcDialog=document.createElement('dialog');mcDialog.className='match-center';mcDialog.setAttribute('aria-label','Detail zápasu');document.body.append(mcDialog);
let mcGame=null,mcData=null,mcTab='overview',mcFilter='all',mcSeq=0,mcSide=0;
const mcStatus=t=>['LIVE','CRIT'].includes(t)?'ŽIVĚ':['OFF','FINAL'].includes(t)?'KONEC':'NAPLÁNOVÁNO';
const mcTabs=[['overview','Přehled','▥'],['events','Události','⚡'],['goals','Góly','🏒'],['roster','Sestavy','☷']];
const mcPeriod=e=>e.periodType==='SO'?'Nájezdy':e.periodType==='OT'?'Prodloužení':`${e.period}. třetina`;
const mcDate=g=>new Date(g.startTimeUTC).toLocaleString('cs-CZ',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Prague'});
const mcPair=()=>mcData?[mcData.away,mcData.home]:[mcGame.awayTeam,mcGame.homeTeam];
const mcEmpty=t=>`<div class="mc-empty">${esc(t)}</div>`;
function mcShell(){const g=mcGame,[a,b]=mcPair(),s=mcData?.state||g.gameState;return `<div class="mc-top"><div><small>BANGER NHL</small><strong>LIVE GAME CENTER</strong></div><button data-mc-close aria-label="Zavřít detail">✕</button></div><div class="mc-scroll"><a class="mc-core-link" href="classic.html?game=${encodeURIComponent(g.id)}&amp;shell=unified">📊 Tip CORE pro tento zápas ↗</a><div class="mc-status"><span class="${s==='LIVE'||s==='CRIT'?'mc-live':''}">${mcStatus(s)}</span>${mcData?.period?`<span>${esc(mcData.period)}. třetina</span>`:''}${mcData?.clock&&!mcData.events.some(e=>e.period===mcData.period&&e.type==='period-end')?`<span>◷ ${esc(mcData.clock)}</span>`:mcData?.events.some(e=>e.period===mcData.period&&e.type==='period-end')&&['LIVE','CRIT'].includes(s)?'<span>Přestávka / konec třetiny</span>':''}</div><div class="mc-score" ${gameStyle(g)}><div>${logo(a.abbrev)}<b>${esc(a.abbrev)}</b></div><strong>${a.score!=null&&b.score!=null?esc(a.score+' : '+b.score):'VS'}</strong><div>${logo(b.abbrev)}<b>${esc(b.abbrev)}</b></div></div><div class="mc-summary"><div><small>ZAČÁTEK · ČR</small><b>${esc(mcDate(g))}</b></div><div><small>STŘELY NA BRANKU</small><b>${esc(a.sog??'–')} : ${esc(b.sog??'–')}</b></div></div><nav class="mc-tabs" aria-label="Detail zápasu">${mcTabs.map(([k,t,i])=>`<button data-mc-tab="${k}" class="${mcTab===k?'active':''}"><span aria-hidden="true">${i}</span>${t}</button>`).join('')}</nav><div id="mc-content"></div><footer>${esc(mcFreshness())}</footer></div>`}
const mcTitle=t=>`<h2 class="mc-heading">${esc(t)}</h2>`;
function mcOverview(){const [a,b]=mcPair(),goals=mcData.events.filter(e=>e.type==='goal'),periods=[...new Set(mcData.events.map(e=>e.period).filter(Boolean))].sort((a,b)=>a-b);const rows=periods.length?`<div class="mc-table"><table><thead><tr><th>Třetina</th>${periods.map(p=>`<th>${p<=3?p+'. tř.':p===4?'OT':'SO'}</th>`).join('')}</tr></thead><tbody>${[a,b].map(t=>`<tr><th>${esc(t.abbrev)}</th>${periods.map(p=>`<td>${goals.filter(e=>e.period===p&&e.team===t.abbrev).length}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:mcEmpty('Rozpis gólů podle třetin zatím není k dispozici.');const metrics=[['sog','Střely na branku'],['hits','Hity'],['blocks','Bloky'],['pim','Trestné minuty'],['takeaways','Zisky puku'],['giveaways','Ztráty puku']];return mcTitle('Výsledky třetin')+rows+mcTitle('Statistiky zápasu')+`<div class="mc-compare"><div class="mc-compare-head"><b>${esc(a.abbrev)}</b><small>POROVNÁNÍ TÝMŮ</small><b>${esc(b.abbrev)}</b></div>${metrics.map(([k,l])=>{if(a[k]==null||b[k]==null)return '';let total=a[k]+b[k],left=total?100*a[k]/total:50;return `<div class="mc-metric"><div><b>${a[k]}</b><span>${esc(l)}</span><b>${b[k]}</b></div><div class="mc-bars"><i style="width:${left}%"></i><i style="width:${100-left}%"></i></div></div>`}).join('')}</div>`}
const mcPenalty=k=>({'holding':'držení','hooking':'hákování','tripping':'podražení','slashing':'sekání','interference':'nedovolené bránění','roughing':'hrubost','high-sticking':'vysoká hůl','high-sticking-double-minor':'vysoká hůl (dvojitý menší trest)','too-many-men-on-the-ice':'příliš mnoho hráčů na ledě','delay-of-game':'zdržování hry','cross-checking':'krosček','boarding':'hrazení','charging':'napadení','fighting':'bitka'}[k]||k||'');
const mcGoalCount=n=>n===1?'1 gól':n>=2&&n<=4?n+' góly':n+' gólů';
function mcEvent(e){const goal=e.type==='goal',pen=e.type==='penalty',shot=e.type==='shot-on-goal';const label=goal?'GÓL':pen?'TREST':shot?'Střela na branku':e.type==='period-start'?'Začátek třetiny':e.type==='period-end'?'Konec třetiny':'Konec zápasu';const title=[label,e.team,e.player].filter(Boolean).join(' · ');let desc=goal?(e.assists.length?'Asistence: '+e.assists.join(', '):'Bez asistence'):pen?[e.duration!=null?e.duration+' min':'',mcPenalty(e.reason)].filter(Boolean).join(' · '):'';return `<article class="mc-event ${goal?'goal':pen?'penalty':shot?'shot':'period'}"><div class="mc-event-time"><small>${esc(mcPeriod(e))}</small><b>${esc(e.time)}</b></div><div><div class="mc-event-title"><strong>${esc(title)}</strong>${goal&&e.awayScore!=null&&e.homeScore!=null?`<b class="mc-goal-score">${esc(e.awayScore+' : '+e.homeScore)}</b>`:''}</div>${desc?`<p>${esc(desc)}</p>`:''}</div></article>`}
function mcEvents(){const all=mcData.events,items=all.filter(e=>mcFilter==='all'||mcFilter==='goals'&&e.type==='goal'||mcFilter==='penalties'&&(e.type==='goal'||e.type==='penalty'));return `<div class="mc-counts"><span><b>${all.filter(e=>e.type==='goal').length}</b> góly</span><span><b>${all.filter(e=>e.type==='shot-on-goal'||e.type==='goal').length}</b> střely</span><span><b>${all.filter(e=>e.type==='penalty').length}</b> tresty</span></div><div class="mc-filters">${[['all','Vše'],['goals','Góly'],['penalties','Góly + tresty']].map(([k,t])=>`<button data-mc-filter="${k}" class="${mcFilter===k?'active':''}">${t}</button>`).join('')}</div>${mcTitle('Časová osa zápasu')}${items.length?items.slice().reverse().map(mcEvent).join(''):mcEmpty('Žádné události v tomto filtru.')}`}
function mcGoals(){const goals=mcData.events.filter(e=>e.type==='goal'),periods=[...new Set(mcData.events.map(e=>e.period).filter(Boolean))].sort((a,b)=>a-b);return mcTitle('Góly a asistence')+(periods.length?periods.map(p=>{const g=goals.filter(e=>e.period===p);return `<section class="mc-period"><div class="mc-period-head"><b>${esc(mcPeriod({period:p,periodType:p===4?'OT':p>4?'SO':''}))}</b><span>${mcGoalCount(g.length)}</span></div>${g.length?g.map(mcEvent).join(''):mcEmpty('Bez gólu')}</section>`}).join(''):mcEmpty('Góly zatím nejsou zaznamenané.'))}
function mcRoster(){return mcTitle('Oficiální zápasové sestavy')+`<p class="mc-note">Hráči v zápisu NHL. Nejedná se o předpokládané formace.</p><div class="mc-filters mc-side-picker">${mcPair().map((t,i)=>`<button data-mc-side="${i}" aria-pressed="${mcSide===i}" class="${mcSide===i?'active':''}">${i?'Domácí':'Hosté'} · ${esc(t.abbrev)}</button>`).join('')}</div><div class="mc-rosters">${mcPair().map((t,i)=>`<section class="mc-roster ${mcSide===i?'mc-selected':''}"><div class="mc-roster-title">${logo(t.abbrev)}<b>${i?'Domácí':'Hosté'} · ${esc(t.abbrev)}</b></div>${[['forwards','Útočníci'],['defense','Obránci'],['goalies','Brankáři']].map(([key,title])=>{const items=t.groups?.[key]||[];return `<h3>${title} <small>${items.length}</small></h3>${items.length?`<div class="mc-player-list">${items.map(p=>`<div><span class="mc-number">${p.number!=null?'#'+esc(p.number):'–'}</span><b>${esc(p.name||'Jméno neuvedeno')}</b><small>${esc(p.position)}</small></div>`).join('')}</div>`:mcEmpty('Zatím nedostupné.')}`}).join('')}</section>`).join('')}</div>`}
function mcRender(){const content=mcDialog.querySelector('#mc-content');if(!content)return;mcDialog.querySelectorAll('[data-mc-tab]').forEach(b=>b.classList.toggle('active',b.dataset.mcTab===mcTab));content.innerHTML=mcData?({overview:mcOverview,events:mcEvents,goals:mcGoals,roster:mcRoster}[mcTab])():mcEmpty(['FUT','PRE'].includes(mcGame.gameState)?'Zápas ještě nezačal. Statistiky a oficiální sestavy se zobrazí po jejich zveřejnění.':'Detail se zatím nepodařilo načíst.');}

/* RELIABILITY 01: poll the published observed match detail, preserving view. */
let mcBusy=0,mcFailed=false;
const mcDetailStamp=d=>{const t=Date.parse(d?.updatedAt);return Number.isFinite(t)?t:-Infinity};
function mcValidDetail(d,id){
  return Boolean(d&&String(d.id)===String(id)&&Number.isFinite(mcDetailStamp(d))&&mcDetailStamp(d)<=Date.now()+300000&&['LIVE','CRIT','OFF','FINAL'].includes(d.state)&&d.away?.abbrev&&d.home?.abbrev&&Array.isArray(d.events)&&d.events.every(e=>e&&typeof e.type==='string'&&(e.type!=='goal'||Array.isArray(e.assists))));
}
function mcAcceptDetail(previous,next,id){
  if(!mcValidDetail(next,id))return false;
  if(previous&&['OFF','FINAL'].includes(previous.state)&&!['OFF','FINAL'].includes(next.state))return false;
  return !previous||mcDetailStamp(next)>mcDetailStamp(previous);
}
function mcDrawPreservingView(){
  const scroll=mcDialog.querySelector('.mc-scroll')?.scrollTop||0;
  const focused=document.activeElement,keys=['data-mc-tab','data-mc-filter','data-mc-side','data-mc-close'];
  const key=focused&&mcDialog.contains(focused)?keys.find(k=>focused.hasAttribute(k)):null;
  const value=key?focused.getAttribute(key):null;
  mcDialog.innerHTML=mcShell();mcRender();
  if(key){const target=Array.from(mcDialog.querySelectorAll('['+key+']')).find(b=>b.getAttribute(key)===value);target?.focus({preventScroll:true})}
  const area=mcDialog.querySelector('.mc-scroll');if(area)area.scrollTop=scroll;
}
async function mcRefresh(token=mcSeq,updateGame=true){
  if(token!==mcSeq||!mcDialog.open||!mcGame||mcBusy===token||document.hidden)return;
  if(mcData&&['OFF','FINAL'].includes(mcData.state))return;
  mcBusy=token;const id=mcGame.id;
  const current=()=>token===mcSeq&&mcDialog.open&&String(mcGame?.id)===String(id);
  const oldGame=JSON.stringify(mcGame),oldFailed=mcFailed;
  let changed=!updateGame;
  try{
    if(updateGame){
      try{const d=await data(true);if(!current())return;const latest=Object.values(d.scores).flat().find(g=>String(g.id)===String(id));if(latest)mcGame=latest}catch{}
    }
    if(!current())return;
    if(['LIVE','CRIT','OFF','FINAL'].includes(mcGame.gameState)||Date.parse(mcGame.startTimeUTC)<=Date.now()){
      let d=null;
      try{d=await request('https://raw.githubusercontent.com/petrmalatnhl19/banger-nhl-live-vol2/main/data/games/'+id+'.json');if(!mcValidDetail(d,id)||mcDetailStamp(d)<mcDetailStamp(mcData))throw Error('Stale detail')}
      catch{try{d=await request('data/games/'+id+'.json')}catch{d=null}}
      if(!current())return;
      mcFailed=!mcValidDetail(d,id)||mcDetailStamp(d)<mcDetailStamp(mcData);
      if(mcAcceptDetail(mcData,d,id)){mcData=d;changed=true}
    }
    if(current()&&(changed||oldGame!==JSON.stringify(mcGame)||oldFailed!==mcFailed))mcDrawPreservingView();
    else if(current()){
      const footer=mcDialog.querySelector('.mc-scroll footer');
      if(footer)footer.textContent=mcFreshness();
    }
  }finally{if(mcBusy===token)mcBusy=0}
}
function mcFreshness(){
  return 'Zdroj: NHL · '+(mcData?'Aktualizováno '+new Date(mcData.updatedAt).toLocaleString('cs-CZ',{timeZone:'Europe/Prague'})+(Date.now()-mcDetailStamp(mcData)>3600000&&!['OFF','FINAL'].includes(mcData.state)?' · STARŠÍ DATA':''):'Detail dosud není dostupný.')+(mcFailed?' · BEZ AKTUALIZACE':'');
}
async function openMatch(id){
  const game=Object.values(snapshot?.scores||{}).flat().find(g=>String(g.id)===String(id));
  if(!game)return;
  const token=++mcSeq;mcGame=game;mcData=null;mcFailed=false;mcTab='overview';mcFilter='all';mcSide=0;
  mcDialog.innerHTML=mcShell();if(!mcDialog.open)mcDialog.showModal();
  mcDialog.querySelector('#mc-content').innerHTML=mcEmpty('Načítám zápas…');
  await mcRefresh(token,false);
}
setInterval(()=>{if(mcDialog.open&&!document.hidden)mcRefresh()},60000);
document.addEventListener('visibilitychange',()=>{if(mcDialog.open&&!document.hidden)mcRefresh()});

document.addEventListener('click',e=>{const b=e.target.closest('[data-match-id]');if(b){e.preventDefault();openMatch(b.dataset.matchId)}});
mcDialog.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.hasAttribute('data-mc-close')){mcSeq++;mcDialog.close()}else if(b.dataset.mcTab){mcTab=b.dataset.mcTab;mcRender();mcDialog.querySelector('.mc-scroll').scrollTop=0}else if(b.dataset.mcSide!==undefined){mcSide=Number(b.dataset.mcSide);mcRender()}else if(b.dataset.mcFilter){mcFilter=b.dataset.mcFilter;mcRender()}});
