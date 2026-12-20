const $=s=>document.querySelector(s), panel=$('#panel');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'}), shift=(d,n)=>new Date(Date.parse(d+'T12:00Z')+n*86400000).toISOString().slice(0,10), pretty=d=>new Date(d+'T12:00Z').toLocaleDateString('cs-CZ',{weekday:'long',day:'numeric',month:'long'}), time=g=>new Date(g.startTimeUTC).toLocaleTimeString('cs-CZ',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Prague'});
const colors={ANA:'#8d431c',BOS:'#74601d',BUF:'#103d83',CAR:'#751d30',CBJ:'#132e4a',CGY:'#79243b',CHI:'#751e32',COL:'#572b3c',DAL:'#13624d',DET:'#781f38',EDM:'#843a19',FLA:'#691c35',LAK:'#33414a',MIN:'#144c41',MTL:'#721e32',NJD:'#7d1d34',NSH:'#735920',NYI:'#17406b',NYR:'#173d85',OTT:'#722531',PHI:'#8d401b',PIT:'#796024',SEA:'#15445b',SJS:'#11616b',STL:'#173c75',TBL:'#14396d',TOR:'#173a73',UTA:'#21486a',VAN:'#13604e',VGK:'#6d572b',WPG:'#204769',WSH:'#713047'};
const logo=(code,cls='mini-logo')=>`<img class="${cls}" loading="lazy" decoding="async" src="https://assets.nhle.com/logos/nhl/svg/${esc(code)}_dark.svg" alt="${esc(code)}">`;
const color=code=>colors[code]||'#23435e', gameStyle=g=>`style="--away:${color(g.awayTeam.abbrev)};--home:${color(g.homeTeam.abbrev)}"`, chip=(name,attr,active=false)=>`<button ${attr} class="${active?'active':''}">${esc(name)}</button>`;
const settled=g=>['FINAL','OFF'].includes(g.gameState), playing=g=>['LIVE','CRIT'].includes(g.gameState), score=g=>g.awayTeam.score!=null&&g.homeTeam.score!=null?`${g.awayTeam.score} : ${g.homeTeam.score}`:'VS', state=g=>settled(g)?'UKONČENO':playing(g)?'ŽIVĚ':'NAPLÁNOVÁNO';
// Own published snapshots remain the base data source; scoreboard display has a separate read-only feed. Keep the old URL flag
// for compatibility with links through the shared classic shell.
const localDataOnly=new URLSearchParams(location.search).get('data')==='local';
async function readPublishedData(path,validate,previous){
  const data=await request(path);
  if(!validate(data)||snapshotStamp(data)<snapshotStamp(previous))throw Error('Starší nebo neplatný snímek');
  return {data,source:'local'};
}
const request=async (url,cache='no-store')=>{const r=await fetch(url,{cache,signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('HTTP '+r.status);return r.json()};
let snapshot=null, last=0, rosters=null,lineups=null,articles=null, tab='home', date=today(), filter='all', stat='players', rankBy='points', term='', lang='cs', seq=0, selected='DAL';
const FAVORITE_KEY='banger-favorite-team-v1', ARENA_VIEW_KEY='banger-arena-last-team-v1';
const validClub=code=>typeof code==='string'&&Object.hasOwn(colors,code);
function readClub(key){try{const code=localStorage.getItem(key);return validClub(code)?code:''}catch{return ''}}
let favorite=readClub(FAVORITE_KEY);
// The old VOL2 key represented browsing, not explicit favorite consent.
selected=readClub(ARENA_VIEW_KEY)||readClub('banger-vol2-team')||favorite||'DAL';
const LINEUP_VIEW_KEY='banger-lineups-last-team-v1';
let lineupClub=readClub(LINEUP_VIEW_KEY)||favorite||'DAL';
const setLogo=()=>{const img=$('#favorite-logo'),code=favorite||'DAL';img.src=`https://assets.nhle.com/logos/nhl/svg/${code}_dark.svg`;img.alt=code};setLogo();
function toggleFavorite(){
 favorite=favorite===selected?'':selected;
 try{if(favorite)localStorage.setItem(FAVORITE_KEY,favorite);else localStorage.removeItem(FAVORITE_KEY)}catch{}
 setLogo();show();
}
window.addEventListener('storage',e=>{if(e.key===FAVORITE_KEY||e.key===null){favorite=readClub(FAVORITE_KEY);setLogo();if(tab==='arena'||tab==='stats')show();else if(tab==='advanced')window.BangerExpandedStats?.refreshFavorite()}});

// RELIABILITY 01: monotonic validated snapshots; share overlapping requests.
let dataPending=null,dataFailed=false,dataSource=null;
const snapshotStamp=d=>{const t=Date.parse(d?.updatedAt);return Number.isFinite(t)?t:-Infinity};
const validSnapshot=d=>Boolean(d&&Number.isFinite(snapshotStamp(d))&&snapshotStamp(d)<=Date.now()+300000&&d.scores&&typeof d.scores==='object'&&!Array.isArray(d.scores)&&Object.values(d.scores).every(games=>Array.isArray(games)&&games.every(g=>g&&g.id!=null&&g.awayTeam?.abbrev&&g.homeTeam?.abbrev))&&Array.isArray(d.standings));
function updateSourceLabel(){
  if(!snapshot)return;
  $('#source-label').textContent='NHL DATA · '+(dataSource==='local'?'VLASTNÍ · ':dataSource==='legacy'?'VOL2 · ':'')+new Date(snapshot.updatedAt).toLocaleTimeString('cs-CZ',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Prague'})+(Date.now()-snapshotStamp(snapshot)>3600000?' · STARŠÍ DATA':'')+(dataFailed?' · BEZ AKTUALIZACE':'');
}
async function data(force=false){
  if(dataPending)return dataPending;
  if(snapshot&&!force&&Date.now()-last<60000){updateSourceLabel();return snapshot}
  dataPending=(async()=>{
    try{
      const result=await readPublishedData('data/nhl.json',validSnapshot,snapshot);
      dataSource=result.source;snapshot=result.data;last=Date.now();dataFailed=false;updateSourceLabel();return snapshot;
    }catch(e){dataFailed=true;updateSourceLabel();if(snapshot)return snapshot;throw e}
  })();
  try{return await dataPending}finally{dataPending=null}
}

// PERFORMANCE 01: independent, deduplicated supplementary loads.
let rosterPending=null,lineupPending=null,newsPending=null,newsLast=0;
async function rosterData(force=false){
  if(rosterPending)return rosterPending;
  if(rosters&&!force)return rosters;
  rosterPending=(async()=>{const d=await request('nhl_rosters.json',force?'no-store':'default');if(!d?.teams||typeof d.teams!=='object')throw Error('Neplatné soupisky');return rosters=d})();
  try{return await rosterPending}finally{rosterPending=null}
}
async function lineupData(force=false){
  if(lineups&&!force)return lineups;
  if(lineupPending)return lineupPending;
  lineupPending=(async()=>{const d=await request('lineups.json','no-store');if(!d?.teams||typeof d.teams!=='object')throw Error('Neplatné sestavy');return lineups=d})();
  try{return await lineupPending}finally{lineupPending=null}
}
async function newsData(force=false){
  if(newsPending)return newsPending;
  if(articles&&!force&&Date.now()-newsLast<300000)return articles;
  newsPending=(async()=>{
    const check=d=>{if(!Array.isArray(d?.articles)||!Number.isFinite(snapshotStamp(d))||snapshotStamp(d)<snapshotStamp(articles))throw Error('Starší nebo neplatné novinky');return d};
    try{
      const d=check(await request('nhl_news.json'));
      newsLast=Date.now();return articles=d;
    }catch(e){if(articles)return articles;throw e}
  })();
  try{return await newsPending}finally{newsPending=null}
}
const empty=(msg='Žádná data pro tuto sekci.')=>`<div class="empty">${esc(msg)}</div>`;
const section=(title,body,link='',wide=false,part='')=>`<section class="section ${wide?'wide':''}"${part?' data-home-part="'+part+'"':''}><div class="section-head"><h2>${esc(title)}</h2>${link}</div>${body}</section>`;
const onward=(label,t)=>`<button data-tab="${t}">${esc(label)} ↗</button>`;
const matchWinner=g=>{if(!settled(g))return "";const a=g.awayTeam?.score,h=g.homeTeam?.score;if(!Number.isFinite(a)||!Number.isFinite(h)||a===h)return "";return a>h?"away":"home"};
// LIVE SCORE 01: presentation-only score overlay through the existing NHL feed.
// Never write live results back into the published snapshot or model inputs.
const liveDays=new Map(), LIVE_POLL_MS=30000, LIVE_STALE_MS=90000;
let liveBusy=false,renderedLiveKey='';
let homePublicDay=null;
// Public fan display only. Never add these rows to the published snapshot or model inputs.
function validateHomePublicSchedule(games,day){
  if(!Array.isArray(games))throw Error('Invalid public schedule');
  const seen=new Set();
  return games.map(g=>{
    const id=String(g?.id??'');
    const away=g?.awayTeam?.abbrev,home=g?.homeTeam?.abbrev;
    if(!/^\d{10}$/.test(id)||seen.has(id)||!Object.hasOwn(colors,away)||!Object.hasOwn(colors,home)||away===home||g.gameDate!==day||!Number.isFinite(Date.parse(g.startTimeUTC))||!['FUT','PRE','LIVE','CRIT','FINAL','OFF'].includes(g.gameState))throw Error('Invalid public game');
    if(liveRank(g)>0&&![g.awayTeam.score,g.homeTeam.score].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('Invalid public score');
    seen.add(id);
    return mergeLiveGame({id:g.id,startTimeUTC:g.startTimeUTC,gameState:g.gameState,awayTeam:{abbrev:away},homeTeam:{abbrev:home}},g);
  }).sort((a,b)=>Date.parse(a.startTimeUTC)-Date.parse(b.startTimeUTC));
}
function homePublicFallback(day,base){
  return !localDataOnly&&!base.length&&homePublicDay?.day===day?homePublicDay.games:null;
}
const liveRank=g=>settled(g)?2:playing(g)?1:0;
function mergeLiveGame(base, incoming){
  if(!incoming||String(incoming.id)!==String(base.id)||incoming.awayTeam?.abbrev!==base.awayTeam.abbrev||incoming.homeTeam?.abbrev!==base.homeTeam.abbrev)return base;
  if(!['FUT','PRE','LIVE','CRIT','FINAL','OFF'].includes(incoming.gameState)||liveRank(incoming)<liveRank(base))return base;
  if(liveRank(incoming)>0&&![incoming.awayTeam.score,incoming.homeTeam.score].every(n=>Number.isSafeInteger(n)&&n>=0))return base;
  const period=incoming.periodDescriptor?.number??incoming.period;
  const clock=incoming.clock?.timeRemaining;
  return {...base,gameState:incoming.gameState,awayTeam:{...base.awayTeam,score:liveRank(incoming)>0?incoming.awayTeam.score:null},homeTeam:{...base.homeTeam,score:liveRank(incoming)>0?incoming.homeTeam.score:null},period:Number.isInteger(period)&&period>0?period:null,periodType:incoming.periodDescriptor?.periodType??null,clock:typeof clock==='string'&&/^\d{1,2}:\d{2}$/.test(clock)?clock:null,intermission:incoming.clock?.inIntermission===true};
}
function liveStatus(g,compact=false){
  if(!playing(g))return state(g);
  const p=g.periodType==='SO'?'NÁJEZDY':g.periodType==='OT'?'PRODL.':g.period?g.period+(compact?'. tř.':'. třetina'):'';
  const clock=typeof g.clock==='string'?g.clock:g.clock?.timeRemaining;
  return ['ŽIVĚ',p,g.intermission?'PŘESTÁVKA':clock].filter(Boolean).join(' · ');
}
function liveScope(){
  if(localDataOnly)return [];
  const now=today(),prev=shift(now,-1);
  if(tab==='home')return [now,prev];
  if(tab==='games'&&[now,prev].includes(date))return [date];
  return [];
}
function scoreboardView(d){
  const scores={...d.scores};
  for(const day of liveScope()){
    const entry=liveDays.get(day);
    if(!entry||!Array.isArray(scores[day]))continue;
    scores[day]=scores[day].map(base=>{
      const live=entry.games.get(String(base.id));
      if(!live||liveRank(live)<liveRank(base))return base;
      if(settled(base)&&settled(live)&&snapshotStamp(d)>entry.at)return base;
      return mergeLiveGame(base,live);
    });
  }
  return {...d,scores};
}
function liveNote(day){
  if(!liveScope().includes(day))return '';
  const entry=liveDays.get(day);
  if(!entry?.at)return ' · živé skóre zatím neověřeno';
  return ' · skóre načteno '+new Date(entry.at).toLocaleTimeString('cs-CZ',{hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'Europe/Prague'})+(entry.failed||Date.now()-entry.at>LIVE_STALE_MS?' · poslední známá data':'');
}
function liveKey(){
  return JSON.stringify(liveScope().map(day=>[day,liveNote(day),Array.from(liveDays.get(day)?.games.values()||[]).map(g=>[g.id,g.gameState,g.awayTeam?.score,g.homeTeam?.score,g.periodDescriptor,g.period,g.clock])]));
}
async function refreshLiveScores(){
  const days=liveScope();
  if(!days.length||!snapshot||liveBusy||viewBusy||refreshBlocked())return;
  liveBusy=true;const id=seq,view=tab;
  try{
    await Promise.all(days.map(async day=>{
      const previous=liveDays.get(day);
      if(previous&&Date.now()-previous.attempt<LIVE_POLL_MS-1000)return;
      const attempt=Date.now();
      try{
        const result=await get('https://api-web.nhle.com/v1/score/'+day);
        const expected=snapshot?.scores?.[day]||[];
        if(!Array.isArray(result?.games)||(!result.games.length&&expected.length))throw Error('Invalid scoreboard');
        const publicHomeGames=['home','games'].includes(view)&&day===today()&&!expected.length?validateHomePublicSchedule(result.games,day):null;
        const games=new Map(previous?.games||[]);
        const ids=new Set();
        for(const game of result.games){
          const key=String(game?.id);
          const base=expected.find(g=>String(g.id)===key);
          if(!base)continue;
          if(ids.has(key)||game.awayTeam?.abbrev!==base.awayTeam.abbrev||game.homeTeam?.abbrev!==base.homeTeam.abbrev||!['FUT','PRE','LIVE','CRIT','FINAL','OFF'].includes(game.gameState)||liveRank(game)>0&&![game.awayTeam.score,game.homeTeam.score].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('Invalid game');
          ids.add(key);
          const old=games.get(key);
          if(old&&liveRank(game)<liveRank(old))throw Error('Regressive scoreboard');
          games.set(key,game);
        }
        if(expected.some(g=>!ids.has(String(g.id))))throw Error('Incomplete scoreboard');
        liveDays.set(day,{games,at:Date.now(),attempt,failed:false});
        if(publicHomeGames!==null)homePublicDay={day,games:publicHomeGames};
      }catch{liveDays.set(day,{games:previous?.games||new Map(),at:previous?.at||0,attempt,failed:true})}
    }));
    for(const day of liveDays.keys())if(![today(),shift(today(),-1)].includes(day))liveDays.delete(day);
    if(id===seq&&view===tab&&!viewBusy&&!refreshBlocked()&&liveKey()!==renderedLiveKey)await show(false,true);
  }finally{liveBusy=false}
}
function miniLiveStatus(g){
  const period=g.periodType==='SO'?'NÁJEZDY':g.periodType==='OT'?'PRODL.':g.period?g.period+'. tř.':'';
  const clock=typeof g.clock==='string'?g.clock:g.clock?.timeRemaining;
  const detail=g.intermission||g.clock?.inIntermission?'PŘEST.':clock;
  return '<span class="live-pill-label">ŽIVĚ</span>'+(period?'<span class="live-pill-period">'+esc(period)+'</span>':'')+(detail?'<span class="live-pill-clock">'+esc(detail)+'</span>':'');
}
function miniGame(g,d){return `<button class="match-row" data-winner="${matchWinner(g)}" data-live="${playing(g)}" ${gameStyle(g)} data-match-id="${esc(g.id)}"><span class="status-pill"${playing(g)?' aria-label="'+esc(liveStatus(g))+'"':''}>${settled(g)?'✓ KONEC':playing(g)?miniLiveStatus(g):esc(time(g))}</span><span class="club">${logo(g.awayTeam.abbrev)} ${esc(g.awayTeam.abbrev)}</span><b class="score-box">${esc(score(g))}</b><span class="club">${esc(g.homeTeam.abbrev)} ${logo(g.homeTeam.abbrev)}</span><span class="chevron">›</span></button>`}
function homePublicRow(g){
  return `<button type="button" class="match-row" data-public-game-id="${esc(g.id)}" data-winner="${matchWinner(g)}" data-live="${playing(g)}" ${gameStyle(g)} aria-label="Detail zápasu ${esc(g.awayTeam.abbrev)} – ${esc(g.homeTeam.abbrev)}"><span class="status-pill">${settled(g)?'✓ KONEC':playing(g)?miniLiveStatus(g):esc(time(g))}</span><span class="club">${logo(g.awayTeam.abbrev)} ${esc(g.awayTeam.abbrev)}</span><b class="score-box">${esc(score(g))}</b><span class="club">${esc(g.homeTeam.abbrev)} ${logo(g.homeTeam.abbrev)}</span><span class="chevron">›</span></button>`;
}
function publicFanDetailHTML(g){
  const localStart=new Date(g.startTimeUTC).toLocaleString('cs-CZ',{timeZone:'Europe/Prague',dateStyle:'medium',timeStyle:'short'});
  return `<form method="dialog" style="text-align:right"><button type="submit" autofocus aria-label="Zavřít detail zápasu">Zavřít ✕</button></form><h2 id="public-fan-title">Detail zápasu</h2><div class="game-top"><div class="game-team game-away">${logo(g.awayTeam.abbrev)}<span>${esc(g.awayTeam.abbrev)}</span></div><div class="game-result"><div class="big-score">${esc(score(g)==='VS'?time(g):score(g))}</div><p class="match-info">${esc(liveStatus(g))}</p></div><div class="game-team game-home">${logo(g.homeTeam.abbrev)}<span>${esc(g.homeTeam.abbrev)}</span></div></div><p>Začátek: ${esc(localStart)} (český čas)</p><p class="section-sub">Oficiální rozpis NHL · stav při otevření detailu</p>`;
}
function openPublicFanDetail(id){
  if(!['home','games'].includes(tab)||localDataOnly||homePublicDay?.day!==today())return;
  const g=homePublicDay.games.find(row=>String(row.id)===String(id));
  if(!g)return;
  if(document.getElementById('public-fan-detail'))return;
  const dialog=document.createElement('dialog');
  dialog.id='public-fan-detail';dialog.className='section';
  dialog.setAttribute('aria-labelledby','public-fan-title');
  dialog.style.cssText='width:min(92vw,440px);max-width:92vw;box-sizing:border-box;color:inherit;background:#0b2236;border:1px solid #78a5ba;border-radius:20px;padding:18px';
  dialog.innerHTML=publicFanDetailHTML(g);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.appendChild(dialog);
  dialog.showModal();
}
function fullGame(g){return `<article class="game-card compact-scoreboard" data-winner="${matchWinner(g)}" data-live="${playing(g)}" ${gameStyle(g)}><div class="game-top"><div class="game-team game-away">${logo(g.awayTeam.abbrev)}<span aria-hidden="true">${esc(g.awayTeam.abbrev)}</span></div><div class="game-result"><div class="big-score">${score(g)==='VS'?esc(time(g)):esc(score(g))}</div><p class="match-info">${esc(liveStatus(g))}</p></div><div class="game-team game-home">${logo(g.homeTeam.abbrev)}<span aria-hidden="true">${esc(g.homeTeam.abbrev)}</span></div></div><button type="button" class="mc-open" data-match-id="${esc(g.id)}" aria-label="Detail zápasu ${esc(g.awayTeam.abbrev)} – ${esc(g.homeTeam.abbrev)}">Detail zápasu <span aria-hidden="true">›</span></button></article>`}
function headshot(p,roster){const group=Object.values(roster?.teams||{}).find(t=>t.abbrev===p.team);const id=group?.playerIds?.[p.name];const year=new Date().getFullYear()-(new Date().getMonth()<7?1:0);return Number.isInteger(id)?`<img class="player-face" src="https://assets.nhle.com/mugs/nhl/${year}${year+1}/${esc(p.team)}/${id}.png" loading="lazy" decoding="async" alt="">`:logo(p.team,'player-face player-face--fallback')}
const leader=(p,i,r)=>`<div class="leader-row" data-rank="${i+1}" style="--club:${color(p.team)}"><span class="rank">${i+1}</span><span class="leader-portrait"><img class="leader-watermark" alt="" aria-hidden="true" loading="lazy" src="https://assets.nhle.com/logos/nhl/svg/${esc(p.team)}_dark.svg">${headshot(p,r)}</span><span class="leader-player"><span class="player-name">${esc(p.name)}</span>${logo(p.team)}</span><span class="value">${esc(p.value)} <small class="point-unit">B</small></span></div>`;
const standing=(p,i)=>`<div class="standing-row" data-rank="${i+1}" style="--club:${color(p.teamAbbrev)}"><span class="rank">${i+1}</span>${logo(p.teamAbbrev)}<span class="name">${esc(p.teamName)}</span><span class="played">${esc(p.gamesPlayed)}</span><span class="points">${esc(p.points)}</span></div>`;
const newsAliases={ANA:['anaheim','ducks'],BOS:['boston','bruins'],BUF:['buffalo','sabres'],CAR:['carolina','hurricanes'],CBJ:['columbus','blue jackets'],CGY:['calgary','flames'],CHI:['chicago','blackhawks'],COL:['colorado','avalanche'],DAL:['dallas'],DET:['detroit','red wings'],EDM:['edmonton','oilers'],FLA:['florida','florid','panthers'],LAK:['los angeles','kings'],MIN:['minnesota'],MTL:['montreal','canadiens'],NJD:['new jersey','devils'],NSH:['nashville','predators'],NYI:['islanders'],NYR:['rangers'],OTT:['ottawa','senators'],PHI:['philadelphia','flyers'],PIT:['pittsburgh','penguins'],SEA:['seattle','kraken'],SJS:['san jose','sharks'],STL:['st louis','st. louis','blues'],TBL:['tampa bay','lightning'],TOR:['toronto','maple leafs'],UTA:['utah','mammoth'],VAN:['vancouver','canucks'],VGK:['vegas','golden knights'],WPG:['winnipeg','jets'],WSH:['washington','capitals']};
const normalizeNews=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ');
function newsTeam(a){for(const source of [a.headline||a.title,a.description]){const normalized=' '+normalizeNews(source)+' ';const candidates=Object.entries(newsAliases).filter(([,words])=>words.some(w=>normalized.includes(' '+w+' ')||(w.length>=6&&normalized.includes(' '+w)))).map(([t])=>t);if(candidates.length===1)return candidates[0];if(candidates.length>1)return null}return null}

const newsStamp=a=>{const t=Date.parse(a.publishedAt||'');return Number.isFinite(t)?t:-Infinity};
const newsOrder=items=>items.slice().sort((a,b)=>{const x=newsStamp(a),y=newsStamp(b);return x===y?0:x>y?-1:1});
const newsDate=a=>Number.isFinite(newsStamp(a))?new Intl.DateTimeFormat('cs-CZ',{day:'numeric',month:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(newsStamp(a))):'Datum neuvedeno';
const newsImageURL=value=>typeof value==='string'&&/^https:\/\/(?:media\.d3\.nhle\.com|assets\.nhle\.com|www\.nhl\.com|nhl\.com)\/[^\s\\<>"']+$/i.test(value)?value:'';
function newsThumb(a,team){const photo=newsImageURL(a.imageUrl);return '<div class="news-thumb '+(team?'club-news':'league-news')+'" aria-hidden="true">'+(team?logo(team):'<span class="news-league-mark">NHL</span>')+(photo?'<img class="news-photo" loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="" src="'+esc(photo)+'">':'')+'</div>'}
const newsCard=(a,i)=>{const team=newsTeam(a),featured=i===0&&Number.isFinite(newsStamp(a));return `<article class="news-card${featured?' news-featured':''}" style="--club:${color(team)}"><div class="news-meta"><b>NHL.com · ${a.language==='cs'?'Česky':'English'}${featured?' · Nejnovější':''}</b><span>${esc(newsDate(a))}</span></div><div class="news-main">${newsThumb(a,team)}<div class="news-copy"><h3><a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${esc(a.headline||a.title)}</a></h3>${a.description?`<details><summary>Popis článku</summary><p>${esc(a.description)}</p></details>`:''}<a class="news-read" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">Přečíst originál ↗</a></div></div></article>`};
const safeNews=d=>(d.articles||[]).filter(a=>a.url?.startsWith('https://www.nhl.com/')&&!/betting|sportsbook|wager|\bodds\b|\bprops\b|\bparlay\b|gambling|casino|sázk|sázen|kurzy/i.test([a.title,a.headline,a.description,a.url].join(' ')));
function homeLeaders(d,r){return (d.skaters?.points||[]).slice(0,5).map((p,i)=>leader(p,i,r)).join('')}
function homeNews(n){return n?(newsOrder(safeNews(n).filter(a=>a.language==='cs')).slice(0,5).map(newsCard).join('')||empty()):empty('Načítám novinky…')}
function patchHomePart(id,part,html){
  if(id!==seq||tab!=='home')return;
  const section=panel.querySelector('[data-home-part="'+part+'"]');
  if(!section)return;
  // Retain the section header and its link. Only update its card contents.
  const header=section.querySelector('.section-head');
  if(!header)return;
  while(header.nextSibling)header.nextSibling.remove();
  header.insertAdjacentHTML('afterend',html);
}
function home(d,r=rosters,n=articles){const now=today(),y=shift(now,-1),baseGames=d.scores[now]||[],publicGames=homePublicFallback(now,baseGames),games=publicGames??baseGames,currentIds=new Set(games.map(g=>String(g.id))),previous=(d.scores[y]||[]).filter(g=>!currentIds.has(String(g.id))),yesterday=previous.filter(settled),overnight=previous.filter(g=>['FUT','PRE','LIVE','CRIT'].includes(g.gameState)).sort((a,b)=>Number(playing(b))-Number(playing(a))||Date.parse(a.startTimeUTC)-Date.parse(b.startTimeUTC));return `<div class="home-grid">${overnight.length?section('⚡ Noční zápasy z předchozího hracího dne','<p class="section-sub">'+esc(pretty(y))+' · '+overnight.filter(playing).length+' živě · '+overnight.filter(g=>!playing(g)).length+' čeká'+esc(liveNote(y))+'</p>'+overnight.map(g=>miniGame(g,y)).join(''),'<button data-game-day="'+esc(y)+'">Zápasy ↗</button>',true,'overnight'):''}${section('⚡ Dnešní zápasy',`<p class="section-sub">${esc(pretty(now))} · hrací den NHL · ${games.length||publicGames!==null?games.length+' zápasů · '+games.filter(playing).length+' živě':'rozpis zatím neověřen'}${publicGames!==null?' · oficiální rozpis NHL':''}${esc(liveNote(now))}</p>`+(games.length?games.map(g=>publicGames!==null?homePublicRow(g):miniGame(g,now)).join(''):empty(publicGames!==null?'Dnes nejsou naplánované zápasy.':'Rozpis dnešních zápasů zatím není dostupný.')),onward('Zápasy','games'),true)}${section('🏒 Lídři produktivity',homeLeaders(d,r),onward('Statistiky','stats'),false,'leaders')}${section('🏆 Nejlepší týmy','<div class="standing-labels"><span>#</span><span>Tým</span><span>Z</span><span>B</span></div>'+d.standings.slice(0,5).map(standing).join(''),onward('Tabulky','standings'))}${section('◷ Včerejší výsledky',yesterday.length?yesterday.map(g=>miniGame(g,y)).join(''):empty('Výsledky nejsou dostupné.'),'',true)}${section('▤ Novinky z NHL',homeNews(n),onward('Všechny novinky','news'),true,'news')}</div>`}
async function games(d){const day=date,items=d.scores[day];let entries=items,publicToday=false;if(!localDataOnly&&day===today()&&(!Array.isArray(items)||!items.length)){
  publicToday=true;
  const cached=homePublicFallback(day,items||[]);
  entries=cached;
  if(cached===null){try{const result=await request('https://api-web.nhle.com/v1/score/'+day);entries=validateHomePublicSchedule(result.games,day);homePublicDay={day,games:entries}}catch{entries=null}}
}else if(!Array.isArray(entries)){try{entries=(await request('https://api-web.nhle.com/v1/score/'+day)).games}catch{entries=null}}const all=entries||[],counts={all:all.length,live:all.filter(playing).length,wait:all.filter(g=>!settled(g)&&!playing(g)).length,done:all.filter(settled).length};const tabs=[['Všechny','all'],['Živě','live'],['Čekají','wait'],['Dohráno','done']];const visible=all.filter(g=>filter==='all'||filter==='live'&&playing(g)||filter==='wait'&&!playing(g)&&!settled(g)||filter==='done'&&settled(g));const rail=Object.keys(d.scores).sort().map(day=>`<button data-date="${day}" class="${day===date?'active':''}">${esc(new Date(day+'T12:00Z').toLocaleDateString('cs-CZ',{weekday:'short'}))}<span>${esc(new Date(day+'T12:00Z').toLocaleDateString('cs-CZ',{day:'numeric',month:'numeric'}))}</span></button>`).join('');return '<div class="games-calendar">'+section('Kalendář zápasů',`<div class="control-line">${chip('‹','data-step="-1"')}<input type="date" id="date" aria-label="Datum" value="${esc(date)}">${chip('›','data-step="1"')}${chip('Dnes','data-date="'+today()+'"')}</div><div class="date-rail">${rail}</div><div class="filters">${tabs.map(([l,k])=>chip(l+' '+counts[k],`data-filter="${k}"`,filter===k)).join('')}</div>`)+`</div><p class="section-sub games-summary">${publicToday&&entries===null?'Rozpis zatím neověřen':all.length+' zápasů'} · ${esc(pretty(date))}${publicToday&&entries!==null?' · oficiální rozpis NHL':''}${esc(liveNote(date))}</p><div class="game-list">${entries?(visible.length?visible.map(publicToday?homePublicRow:fullGame).join(''):empty('Žádné zápasy v tomto filtru.')):empty(publicToday?'Rozpis dnešních zápasů zatím není dostupný.':'Datum je mimo dostupný datový snímek.')}</div>`}
const leaderMap=(groups)=>{const m=new Map();for(const [key,list] of Object.entries(groups||{}))for(const p of list){const k=p.name+'|'+p.team;if(!m.has(k))m.set(k,{name:p.name,team:p.team});m.get(k)[key]=p.value}return [...m.values()]};
const format=(v,k)=>v==null?'–':k==='savePctg'?(v<=1?v*100:v).toFixed(1)+' %':k==='goalsAgainstAverage'?v.toFixed(2):v;
function table(headers,rows,clubCodes=[]){return `<div class="table-wrap" tabindex="0" role="region" aria-label="Statistiky – posuvná tabulka"><table class="stats-table"><thead><tr>${headers.map(x=>`<th scope="col">${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map((r,i)=>`<tr>${r.map((v,k)=>{const team=clubCodes[i],showLogo=Object.prototype.hasOwnProperty.call(colors,team)&&k===(headers[1]==='Klub'?1:2);return `<td>${showLogo?`<span class="stats-club">${logo(team)}<span>${esc(v)}</span></span>`:esc(v)}</td>`}).join('')}</tr>`).join('')}</tbody></table></div>`}
// ART 36: season totals from an independent, complete official stats snapshot.
let seasonStats=null,seasonPending=null,seasonLast=0,statsLimit=30;
const skaterKeys=[['points','Body'],['goals','Góly'],['assists','Asistence'],['timeOnIcePerGame','Čas na ledě / zápas'],['shots','Střely'],['hits','Hity'],['blockedShots','Bloky'],['plusMinus','+/-']];
const goalieKeys=[['wins','Výhry'],['savePctg','Úspěšnost'],['goalsAgainstAverage','Průměr inkasovaných gólů'],['shutouts','Čistá konta']];
const currentSeason=()=>{const n=new Date(),y=n.getUTCFullYear()-(n.getUTCMonth()<6?1:0);return Number(String(y)+String(y+1))};
function validSeasonStats(d){return d?.season===currentSeason()&&Number.isFinite(snapshotStamp(d))&&d.countryDefinition==='birthCountry'&&Array.isArray(d.skaters)&&d.skaters.length>0&&Array.isArray(d.goalies)&&d.goalies.length>0}
async function seasonData(force=false){
 if(seasonPending)return seasonPending;
 if(seasonStats&&!force&&Date.now()-seasonLast<300000)return seasonStats;
 seasonPending=(async()=>{try{const result=await readPublishedData('data/player-stats.json',validSeasonStats,seasonStats);seasonLast=Date.now();return seasonStats=result.data}catch{return seasonStats}})();
 try{return await seasonPending}finally{seasonPending=null}
}
function statValue(v,k){if(!Number.isFinite(v))return '–';if(k==='timeOnIcePerGame'){const s=Math.round(v);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}return format(v,k)}
// ART 36R2: ID-based display names, official positions, league alignment fallback.
const czechNames={8476292:'Ondřej Palát',8476881:'Tomáš Hertl',8477956:'David Pastrňák',8480039:'Martin Nečas',8482877:'Jaroslav Chmelař',8483460:'David Jiříček',8483468:'Jiří Kulich',8484790:'Adam Jiříček',8478435:'Dan Vladař',8480843:'Lukáš Dostál',8482487:'Jakub Dobeš'};
const statName=p=>['CZE','CZ','CSK'].includes(p.country)&&Object.hasOwn(czechNames,p.id)?czechNames[p.id]:p.name;
const foldStat=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('cs');
let statPosition='all',teamGroup='league',rankDirection=null;
const defaultDirection=k=>k==='goalsAgainstAverage'?'asc':'desc';
const sortDirection=k=>rankDirection||defaultDirection(k);
function rosterPositions(r){
 const map=new Map();
 for(const club of Object.values(r?.teams||{}))for(const [group,code] of [['forwards','F'],['defense','D']])for(const name of club[group]||[]){
  const id=club.playerIds?.[name];if(Number.isInteger(id)){const prev=map.get(id);map.set(id,prev&&prev!==code?'?':code)}
 }
 return map;
}
function statPositionOf(p,positions){
 if(p.position==='D')return 'D';
 if(['C','L','R','LW','RW','F'].includes(p.position))return 'F';
 return positions.get(p.id)||'?';
}
function rankStats(rows,key,term='',cz=false,position='all',positions=new Map(),direction=defaultDirection(key)){
 const q=foldStat(term);
 return rows.filter(p=>(!cz||['CZE','CZ','CSK'].includes(p.country))&&Number.isFinite(p[key])&&(position==='all'||statPositionOf(p,positions)===position)&&(!q||foldStat(statName(p)+' '+p.name+' '+p.team).includes(q))).sort((a,b)=>(direction==='asc'?a[key]-b[key]:b[key]-a[key])||statName(a).localeCompare(statName(b),'cs'));
}
// Verified league alignment for 2026/27: https://www.nhl.com/info/teams/
// Prefer published NHL conference/division metadata when present.
const leagueDivisions={Atlantic:['BOS','BUF','DET','FLA','MTL','OTT','TBL','TOR'],Metropolitan:['CAR','CBJ','NJD','NYI','NYR','PHI','PIT','WSH'],Central:['CHI','COL','DAL','MIN','NSH','STL','UTA','WPG'],Pacific:['ANA','CGY','EDM','LAK','SJS','SEA','VAN','VGK']};
const divisionOf=t=>Object.hasOwn(leagueDivisions,t.division)?t.division:(currentSeason()===20262027?Object.keys(leagueDivisions).find(k=>leagueDivisions[k].includes(t.teamAbbrev)):null);
const conferenceOf=t=>['Eastern','Western'].includes(t.conference)?t.conference:['Atlantic','Metropolitan'].includes(divisionOf(t))?'Eastern':['Central','Pacific'].includes(divisionOf(t))?'Western':null;
function standingGroups(rows,group){
 if(group==='league')return [['Celá NHL',rows]];
 const groups=group==='conference'?[['Východní konference','Eastern'],['Západní konference','Western']]:[['Atlantická divize','Atlantic'],['Metropolitní divize','Metropolitan'],['Centrální divize','Central'],['Pacifická divize','Pacific']];
 const key=group==='conference'?conferenceOf:divisionOf;
 const result=groups.map(([label,code])=>[label,rows.filter(t=>key(t)===code).sort((a,b)=>{const k=group==='conference'?'conferenceRank':'divisionRank';return Number.isFinite(a[k])&&Number.isFinite(b[k])?a[k]-b[k]:0})]);
 const unknown=rows.filter(t=>!groups.some(([,code])=>key(t)===code));if(unknown.length)result.push(['Nezařazené kluby',unknown]);return result;
}
// ART 36R3: standings positions only, not a forecast or a clinch indicator.
// Use complete official NHL conference/division ranks; omit markers if incomplete.
function playoffPositions(rows){
 const result=new Map();
 if(!Array.isArray(rows)||rows.length!==32||new Set(rows.map(t=>t.teamAbbrev)).size!==32)return result;
 const divisions=Object.keys(leagueDivisions),conferences=['Eastern','Western'];
 const validRanks=(list,key,n)=>list.length===n&&list.map(t=>t[key]).sort((a,b)=>a-b).every((v,i)=>v===i+1);
 if(!rows.every(t=>divisions.includes(t.division)&&conferences.includes(t.conference)&&(['Atlantic','Metropolitan'].includes(t.division)?'Eastern':'Western')===t.conference))return result;
 for(const division of divisions)if(!validRanks(rows.filter(t=>t.division===division),'divisionRank',8))return result;
 for(const conference of conferences)if(!validRanks(rows.filter(t=>t.conference===conference),'conferenceRank',16))return result;
 for(const t of rows)if(t.divisionRank<=3)result.set(t.teamAbbrev,{kind:'division',label:'D'+t.divisionRank,title:'Aktuálně '+t.divisionRank+'. místo v divizi'});
 for(const conference of conferences){
  const wild=rows.filter(t=>t.conference===conference&&!result.has(t.teamAbbrev)).sort((a,b)=>a.conferenceRank-b.conferenceRank).slice(0,2);
  wild.forEach((t,i)=>result.set(t.teamAbbrev,{kind:'wild',label:'WC'+(i+1),title:'Aktuální wild card '+(i+1)}));
 }
 return result;
}
const standingsColumns=[['gamesPlayed','Z','Zápasy'],['points','B','Body'],['wins','V','Výhry'],['losses','P','Prohry'],['otLosses','PP','Prohry po prodloužení nebo nájezdech'],['goalFor','VG','Vstřelené góly'],['goalAgainst','IG','Inkasované góly']];
const standingsShortNames={"ANA":"Ducks","BOS":"Bruins","BUF":"Sabres","CAR":"Hurricanes","CBJ":"Blue Jackets","CGY":"Flames","CHI":"Blackhawks","COL":"Avalanche","DAL":"Stars","DET":"Red Wings","EDM":"Oilers","FLA":"Panthers","LAK":"Kings","MIN":"Wild","MTL":"Canadiens","NJD":"Devils","NSH":"Predators","NYI":"Islanders","NYR":"Rangers","OTT":"Senators","PHI":"Flyers","PIT":"Penguins","SEA":"Kraken","SJS":"Sharks","STL":"Blues","TBL":"Lightning","TOR":"Maple Leafs","UTA":"Mammoth","VAN":"Canucks","VGK":"Golden Knights","WPG":"Jets","WSH":"Capitals"};
function premiumStandings(rows,positions,favorite){
 return '<div class="table-wrap standings-results" tabindex="0" role="region" aria-label="Posuvná týmová tabulka"><table class="stats-table premium-standings"><colgroup><col class="stand-rank-col"><col class="stand-team-col">'+standingsColumns.map(([k])=>'<col class="stand-num-col'+(k==='goalFor'||k==='goalAgainst'?' stand-goal-col':'')+'">').join('')+'</colgroup><thead><tr><th scope="col">#</th><th scope="col">Klub</th>'+standingsColumns.map(([k,label,title])=>'<th scope="col" title="'+esc(title)+'"'+(k==='points'?' class="stand-points"':'')+'>'+label+'</th>').join('')+'</tr></thead><tbody>'+rows.map(({t,rank})=>{
  const code=t.teamAbbrev,slot=positions.get(code),fav=code===favorite;
  const marker=slot?'<span class="stand-slot" data-slot="'+slot.kind+'" title="'+esc(slot.title)+'" aria-label="'+esc(slot.title)+'">'+slot.label+'</span>':'';
  return '<tr data-place="'+rank+'" data-favorite="'+fav+'" style="--club:'+color(code)+'"><td><span class="stand-rank">'+rank+'</span></td><td><span class="stand-club" title="'+esc(t.teamName)+'">'+logo(code)+(fav?'<span class="stand-favorite stand-fav-star" aria-label="Oblíbený klub" title="Oblíbený klub">★</span>':'')+'<span class="stand-club-copy"><span class="stand-name" aria-label="'+esc(t.teamName)+'"><span class="stand-name-full">'+esc(t.teamName)+'</span><span class="stand-name-short" aria-hidden="true">'+esc(standingsShortNames[code]||code)+'</span></span>'+(slot?'<span class="stand-markers">'+marker+'</span>':'')+'</span></span></td>'+standingsColumns.map(([k])=>'<td'+(k==='points'?' class="stand-points"':'')+'>'+esc(t[k]??'–')+'</td>').join('')+'</tr>';
 }).join('')+'</tbody></table></div>';
}
function standingsLegend(positions){
 return (positions.size?'<span class="stand-key"><i class="stand-slot" data-slot="division">D</i> první 3 v divizi</span><span class="stand-key"><i class="stand-slot" data-slot="wild">WC</i> wild card</span>':'<span>Postupová místa nejsou dostupná – neúplné pořadí NHL.</span>')+'<span class="stand-key"><b class="stand-favorite">★</b> oblíbený klub</span>';
}
function statPortrait(p,r){const team=String(p.team||'');if(Number.isInteger(p.id)&&/^[A-Z]{3}$/.test(team))return '<img class="stat-face" alt="" loading="lazy" decoding="async" src="https://assets.nhle.com/mugs/nhl/'+currentSeason()+'/'+esc(team)+'/'+p.id+'.png">';return headshot(p,r)}
function stats(d,full=seasonStats,r=rosters){
 const modes=[['Hráči','players'],['Brankáři','goalies'],['Týmy / tabulka','standings'],['🇨🇿 Češi','czech']];
 const cz=stat==='czech'||stat==='czech-goalies',isGoalie=stat==='goalies'||stat==='czech-goalies',isTeams=stat==='standings';
 const keys=isTeams?[]:isGoalie?goalieKeys:skaterKeys;
 const positions=rosterPositions(r);
 const positionFilter=isGoalie||isTeams?'all':statPosition;
 const rankKeys=keys.length?[['gamesPlayed','Zápasy'],...keys]:[];
 if(rankKeys.length&&!rankKeys.some(([k])=>k===rankBy)){rankBy=keys[0][0];rankDirection=null}
 const active=rankKeys.find(([k])=>k===rankBy),label=active?.[1]||'';
 const controls='<div class="table-controls stats-modes">'+modes.map(([l,k])=>chip(l,'data-stat="'+k+'"',k===stat||k==='czech'&&cz)).join('')+'</div>'+
 (cz?'<div class="filters stats-country">'+chip('Hráči v poli','data-stat="czech"',!isGoalie)+chip('Brankáři','data-stat="czech-goalies"',isGoalie)+'</div>':'')+
 (!isGoalie&&!isTeams?'<div class="filters stats-position">'+[['Všichni','all'],['Útočníci','F'],['Obránci','D']].map(([l,k])=>chip(l,'data-stat-position="'+k+'"',statPosition===k)).join('')+'</div>':'')+
 (isTeams?'<div class="filters stats-position">'+[['Liga','league'],['Konference','conference'],['Divize','division']].map(([l,k])=>chip(l,'data-team-group="'+k+'"',teamGroup===k)).join('')+'</div>':'')+
 '<div class="control-line stats-controls">'+(keys.length?'<select id="rank-by" aria-label="Řadit">'+rankKeys.map(([k,l])=>'<option value="'+k+'" '+(rankBy===k?'selected':'')+'>'+esc(l)+'</option>').join('')+'</select>':'')+'<input id="search" aria-label="Hledat hráče nebo tým" placeholder="Hledat…" value="'+esc(term)+'"><button data-search>Hledat</button></div>';
 if(isTeams){
  const groups=standingGroups(d.standings,teamGroup),positions=playoffPositions(d.standings);
  return '<div class="stats-page stats-teams">'+section('Statistiky NHL',controls+'<p class="section-sub">Tabulka NHL · '+(teamGroup==='league'?'liga':teamGroup==='conference'?'konference':'divize')+'</p><div class="stand-legend">'+standingsLegend(positions)+'</div><p class="stand-note">Průběžné postupové pozice, nikoliv jistota postupu.</p>')+groups.map(([label,list])=>{const rows=list.map((t,i)=>({t,rank:i+1})).filter(({t})=>!term||foldStat(t.teamName+' '+t.teamAbbrev).includes(foldStat(term)));return section(label,rows.length?premiumStandings(rows,positions,favorite):empty('Žádný klub v tomto výběru.'))}).join('')+'</div>';
 }
 const source=full?(isGoalie?full.goalies:full.skaters):cz?[]:leaderMap(isGoalie?d.goalies:d.skaters);
 const ranked=rankStats(source,rankBy,term,cz,positionFilter,positions,sortDirection(rankBy));
 const unknownPositions=!isGoalie&&source.filter(p=>(!cz||['CZE','CZ','CSK'].includes(p.country))&&statPositionOf(p,positions)==='?').length;
 const info=full?'Sezóna '+String(full.season).slice(0,4)+'/'+String(full.season).slice(4)+' · aktualizace '+new Date(full.updatedAt).toLocaleString('cs-CZ',{timeZone:'Europe/Prague'})+(cz?' · hráči narození v Česku dle NHL':''):'Rozšířený import zatím není dostupný · původní žebříčky';
 const podium=ranked.slice(0,3).map((p,i)=>'<article class="stat-podium" data-place="'+(i+1)+'" style="--club:'+color(p.team)+'"><div class="stat-podium-top"><b>'+(i+1)+'</b>'+(/^[A-Z]{3}$/.test(p.team)?logo(p.team):'')+'</div><div class="stat-podium-face">'+statPortrait(p,r)+'</div><strong>'+esc(statName(p))+'</strong><span class="stat-podium-value">'+esc(statValue(p[rankBy],rankBy))+'</span><small>'+esc(label)+'</small></article>').join('');
 const shortLabels={points:'B',goals:'G',assists:'A',timeOnIcePerGame:'Čas/záp.',shots:'Střely',hits:'Hity',blockedShots:'Bloky',plusMinus:'+/-',wins:'V',savePctg:'Úsp. %',goalsAgainstAverage:'GAA',shutouts:'SO'};
 const cols=rankBy==='gamesPlayed'?[['gamesPlayed','Z'],...keys]:[['gamesPlayed','Z'],...keys.filter(([k])=>k===rankBy),...keys.filter(([k])=>k!==rankBy)];
 const header=([k,l])=>'<th scope="col" title="'+esc(l)+'" '+(k===rankBy?'class="stat-active" aria-sort="'+(sortDirection(k)==='asc'?'ascending':'descending')+'"':'')+'><button type="button" class="stat-sort" data-rank-sort="'+k+'" aria-label="Řadit: '+esc(l)+'">'+esc(shortLabels[k]||l)+(k===rankBy?(sortDirection(k)==='asc'?' ↑':' ↓'):'')+'</button></th>';
 const tableHtml='<div class="table-wrap stat-results" tabindex="0" role="region" aria-label="Posuvná tabulka statistik"><table class="stats-table"><thead><tr><th scope="col">#</th><th scope="col">Hráč</th><th scope="col">Tým</th>'+cols.map(header).join('')+'</tr></thead><tbody>'+ranked.slice(0,statsLimit).map((p,i)=>'<tr style="--club:'+color(p.team)+'"><td>'+(i+1)+'</td><td><span class="stat-person">'+statPortrait(p,r)+'<span>'+esc(statName(p))+'</span></span></td><td><span class="stats-club">'+(/^[A-Z]{3}$/.test(p.team)?logo(p.team):'')+esc(p.team)+'</span></td>'+cols.map(([k])=>'<td'+(k===rankBy?' class="stat-active"':'')+'>'+esc(statValue(p[k],k))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
 return '<div class="stats-page'+(cz?' stats-czech':'')+'">'+section('Statistiky NHL',controls+'<p class="section-sub">'+esc(info)+(unknownPositions?' · pozice neznámá: '+unknownPositions:'')+'</p>')+(podium?'<div class="stat-podium-grid">'+podium+'</div>':'')+section('Pořadí · '+label,ranked.length?'<p class="stats-scroll-hint">Další sloupce posunem do strany ↔</p>'+tableHtml+(ranked.length>statsLimit?'<button class="stats-more" data-stats-more>Další hráči ('+Math.min(statsLimit,ranked.length)+' / '+ranked.length+')</button>':''):empty(full?'Žádní hráči v tomto výběru.':'Tato kategorie čeká na rozšířený import NHL.'))+'</div>';
}

// ART 38R3 — independently loaded historical data; no historical totals in UI code.
let arenaView='season';
const arenaViews=[['season','Sezóna'],['players','Hráči'],['history','Historie']];
const arenaSwitch=()=>'<div class="arena-switch" role="group" aria-label="Část klubové arény">'+arenaViews.map(([key,label])=>'<button type="button" data-arena-view="'+key+'" aria-pressed="'+(arenaView===key)+'" class="'+(arenaView===key?'active':'')+'">'+label+'</button>').join('')+'</div>';

let clubHistoryData=null,clubHistoryPending=null,clubRecordsData=null,clubRecordsPending=null;
async function loadClubHistory(){
 if(clubHistoryData)return clubHistoryData;if(clubHistoryPending)return clubHistoryPending;
 clubHistoryPending=request('data/club-history.json','default').then(d=>{if(d?.schema!==1||Object.keys(d.cups||{}).length!==32||!Array.isArray(d.conn))throw Error('Neplatná historická databáze');return clubHistoryData=d}).catch(()=>null);
 try{return await clubHistoryPending}finally{clubHistoryPending=null}
}
async function loadClubRecords(force=false){
 if(clubRecordsData&&!force)return clubRecordsData;if(clubRecordsPending)return clubRecordsPending;
 clubRecordsPending=request('data/club-records.json').then(d=>{if(d?.schema!==1||!d.clubs||typeof d.clubs!=='object')throw Error('Neplatné historické rekordy');return clubRecordsData=d}).catch(()=>clubRecordsData);
 try{return await clubRecordsPending}finally{clubRecordsPending=null}
}
const historyLink=(url,label)=>typeof url==='string'&&/^https:\/\//.test(url)?'<a class="arena-history-link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+' ↗</a>':'';
const historyPortrait=(id)=>Number.isInteger(id)&&id>0?'<img class="arena-legacy-face" alt="" loading="lazy" decoding="async" src="https://assets.nhle.com/mugs/nhl/latest/'+id+'.png">':'';
function historyLeaderboards(c){
 const groups=[['skaters','Hráči v poli',[['points','Body'],['goals','Góly'],['assists','Asistence'],['gamesPlayed','Zápasy']]],['goalies','Brankáři',[['wins','Výhry'],['shutouts','Čistá konta'],['gamesPlayed','Zápasy']]]];
 return groups.map(([kind,title,metrics])=>'<h3 class="group-title">Historické TOP 10 · '+title+'</h3>'+(c?.[kind]?'<p class="arena-note">Základní část · klubová organizace · '+esc(lineupDate(c[kind+'UpdatedAt']))+'</p>'+(kind==='goalies'&&Object.values(c.goalieMissingMetrics||{}).some(n=>n>0)?'<p class="arena-note">Žebříčky podle dostupných hodnot NHL Records. Chybějící údaje nejsou započítány jako nula (výhry: '+esc(String(c.goalieMissingMetrics.wins||0))+', čistá konta: '+esc(String(c.goalieMissingMetrics.shutouts||0))+').</p>':'')+metrics.map(([key,label])=>{const rows=c[kind][key];return Array.isArray(rows)&&rows.length?'<details class="arena-history-rank"'+(key==='points'?' open':'')+'><summary>'+esc(label)+'</summary>'+rows.slice(0,10).map((p,i)=>'<div class="arena-history-row" data-place="'+(i+1)+'"><span class="arena-history-place">'+(i+1)+'</span>'+historyPortrait(p.id)+'<strong>'+esc(p.name)+'</strong><b>'+esc(p.value.toLocaleString('cs-CZ'))+'</b></div>').join('')+'</details>':''}).join(''):empty('Tento žebříček zatím nemá ověřená data.'))).join('');
}
// ART 38R5 — stylized back-view hockey sweaters; current club-inspired colours, not historical replicas.
// Separate illustration palettes from the UI accent palette.
const jerseyPalettes={"ANA":["#f47a20","#101820","#ffffff","#b9975b","black"],"BOS":["#141414","#ffb81c","#ffffff","#ffb81c","gold"],"BUF":["#003087","#ffb81c","#ffffff","#ffb81c","gold"],"CAR":["#141414","#cc0000","#ffffff","#cc0000","red"],"CBJ":["#002654","#ce1126","#ffffff","#ce1126","red"],"CGY":["#c8102e","#f1be48","#ffffff","#f1be48","gold"],"CHI":["#cf0a2c","#141414","#ffffff","#141414","black"],"COL":["#6f263d","#236192","#ffffff","#a2aaad","blue"],"DAL":["#006847","#111111","#ffffff","#b4b8bd","black"],"DET":["#ce1126","#ffffff","#ffffff","#ffffff","white"],"EDM":["#003087","#fc4c02","#ffffff","#fc4c02","orange"],"FLA":["#c8102e","#041e42","#ffffff","#b9975b","navy"],"LAK":["#111111","#a2aaad","#ffffff","#a2aaad","silver"],"MIN":["#154734","#a6192e","#eee3c7","#ddcba4","cream"],"MTL":["#af1e2d","#192168","#ffffff","#ffffff","chest"],"NJD":["#ce1126","#111111","#ffffff","#111111","black"],"NSH":["#ffb81c","#041e42","#041e42","#ffffff","navy"],"NYI":["#00539b","#f47d30","#ffffff","#f47d30","orange"],"NYR":["#0038a8","#ce1126","#ffffff","#ce1126","red"],"OTT":["#111111","#da1a32","#ffffff","#d4af37","red"],"PHI":["#f74902","#111111","#ffffff","#ffffff","black"],"PIT":["#111111","#ffb81c","#ffffff","#ffb81c","gold"],"SEA":["#001628","#99d9d9","#e5f4f4","#e9072b","ice"],"SJS":["#006d75","#111111","#ffffff","#ea7200","black"],"STL":["#0059a5","#ffb81c","#ffffff","#ffb81c","gold"],"TBL":["#002868","#ffffff","#ffffff","#ffffff","white"],"TOR":["#00205b","#ffffff","#ffffff","#ffffff","white"],"UTA":["#111111","#69b3e7","#ffffff","#69b3e7","ice"],"VAN":["#00205b","#00843d","#ffffff","#00843d","green"],"VGK":["#b4975a","#333f42","#ffffff","#c8102e","gold"],"WPG":["#041e42","#4f83b6","#ffffff","#a2aaad","blue"],"WSH":["#c8102e","#041e42","#ffffff","#ffffff","navy"]};
function jerseySurname(name){
 const n=String(name||'').trim();
 if(/^In Honor of/i.test(n))return /Fans/i.test(n)?'FANS':'TRIBUTE';
 if(/St\. Louis$/i.test(n))return 'ST. LOUIS';
 return (n.split(/\s+/).pop()||'').toLocaleUpperCase('en');
}
// ART 38R6: original shaded sweater artwork, back view with club-specific trim.
function retiredJersey(code,p){
 const [body,band,ink,trim,style]=jerseyPalettes[code]||['#163b54','#b1d0df','#ffffff','#b1d0df','white'];
 const name=jerseySurname(p.name),num=String(p.number??'');
 let hash=0;for(const c of String(p.name||''))hash=(Math.imul(hash,31)+c.codePointAt(0))>>>0;
 const id='jersey-'+(Object.hasOwn(jerseyPalettes,code)?code:'unknown')+'-'+hash+'-'+num.replace(/[^0-9]/g,'');
 const ref=k=>'url(#'+id+'-'+k+')';
 const shape='M57 12 Q69 19 83 19 Q97 19 109 12 L128 17 Q142 22 148 41 L163 112 Q163 116 159 117 L141 121 L130 72 L130 128 Q83 137 36 128 L36 72 L25 121 L7 117 Q3 116 3 112 L18 41 Q24 22 38 17Z';
 const stripe=code==='DAL'?'#ffffff':trim;
 const patch='<path d="M37 24 L44 26 L42 34 L34 32Z M129 24 L122 26 L124 34 L132 32Z" fill="'+trim+'" opacity=".65" stroke="'+band+'" stroke-width=".6"/>';
 const yoke=code!=='DAL'&&['navy','blue','gold','orange','black','red'].includes(style)?'<path d="M37 18 Q61 10 83 21 Q105 10 129 18 L133 35 Q109 30 83 34 Q57 30 33 35Z" fill="'+band+'"/>':'';
 const center=style==='chest'?'<path d="M35 64 H131 V88 H35Z" fill="'+band+'"/><path d="M35 63 H131 M35 89 H131" stroke="'+trim+'" stroke-width="2"/>':'';
 const sleeve=(mirror)=>'<g'+(mirror?' transform="translate(166 0) scale(-1 1)"':'')+'><path d="M10 80 L34 86 L31 102 L7 96Z" fill="'+band+'"/><path d="M10 79 L34 85 L33 90 L9 84Z M8 93 L31 99 L30 104 L7 98Z" fill="'+stripe+'"/><path d="M19 48 Q18 75 10 106 M29 57 L23 110" stroke="#000" stroke-opacity=".20" stroke-width="2" fill="none"/><path d="M23 37 Q18 54 16 70" stroke="#fff" stroke-opacity=".18" stroke-width="2" fill="none"/></g>';
 const numberSize=num.length>2?35:53,nameSize=name.length>12?9:name.length>9?10:12;
 const contrast=(a,b)=>{const lum=h=>{const rgb=h.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4));return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]};return (Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05)};
 const lettering=contrast(ink,body)>=3?ink:contrast('#ffffff',body)>contrast('#111111',body)?'#ffffff':'#111111';
 return '<svg class="arena-jersey-back" viewBox="0 0 267 300" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg"><defs>'+
 '<linearGradient id="'+id+'-fabric" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#000" stop-opacity=".55"/><stop offset=".18" stop-color="#000" stop-opacity=".10"/><stop offset=".39" stop-color="#fff" stop-opacity=".14"/><stop offset=".61" stop-color="#fff" stop-opacity=".035"/><stop offset=".84" stop-color="#000" stop-opacity=".17"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient>'+
 '<linearGradient id="'+id+'-depth" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".15"/><stop offset=".25" stop-color="#fff" stop-opacity="0"/><stop offset=".75" stop-color="#000" stop-opacity=".07"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></linearGradient>'+
 '<pattern id="'+id+'-mesh" width="3" height="3" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".42" fill="#fff" opacity=".13"/></pattern><clipPath id="'+id+'-clip"><path d="'+shape+'"/></clipPath></defs>'+
 '<g transform="translate(9 45) scale(1.5)"><path d="'+shape+'" transform="translate(1 5)" fill="#000" opacity=".46"/><path d="'+shape+'" fill="'+body+'" stroke="#000" stroke-opacity=".55" stroke-width="1.2"/><g clip-path="'+ref('clip')+'">'+yoke+center+sleeve(false)+sleeve(true)+
 '<path d="M35 108 Q83 114 131 108 L131 127 Q83 136 35 127Z" fill="'+band+'"/><path d="M35 108 Q83 114 131 108 M35 125 Q83 132 131 125" stroke="'+stripe+'" stroke-width="5" fill="none"/>'+
 '<path d="'+shape+'" fill="'+ref('fabric')+'"/><path d="'+shape+'" fill="'+ref('depth')+'"/><path d="'+shape+'" fill="'+ref('mesh')+'"/>'+
 '<path d="M56 12 Q83 28 110 12 L110 17 Q83 35 56 17Z" fill="'+ink+'"/><path d="M61 13 Q83 24 105 13 L105 15 Q83 29 61 15Z" fill="'+band+'"/>'+
 '<path d="M38 20 Q48 35 36 72 M128 20 Q118 35 130 72 M40 71 Q45 91 41 106 M126 71 Q121 91 125 106" stroke="#000" stroke-opacity=".27" stroke-width="1.5" fill="none"/>'+
 '<path d="M43 22 Q51 38 41 70 M123 22 Q115 38 125 70 M45 83 L48 105 M121 83 L118 105" stroke="#fff" stroke-opacity=".15" stroke-width="1" fill="none"/>'+patch+
 '<text x="83" y="43" text-anchor="middle" font-family="Arial, sans-serif" font-weight="800" font-size="'+nameSize+'" textLength="'+Math.min(83,Math.max(15,name.length*nameSize*.62))+'" lengthAdjust="spacingAndGlyphs" fill="'+lettering+'">'+esc(name)+'</text>'+
 '<text x="83" y="94" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="'+numberSize+'" letter-spacing="-1.5" paint-order="stroke fill" stroke="'+(lettering===band?body:band)+'" stroke-width="2.8" stroke-linejoin="round" fill="'+lettering+'">'+esc(num)+'</text></g></g><path d="M24 263 H243" stroke="'+trim+'" stroke-opacity=".45" stroke-width="1"/><text x="133.5" y="281" text-anchor="middle" font-family="Arial,sans-serif" font-weight="800" font-size="10" letter-spacing="3" fill="#b9d1de">BANGER · LEGACY</text></svg>';
}
// ART 38R12 — BANGER's editorial gallery, not an official Hall of Fame membership list.
function arenaHallOfFame(code,h,c){
 const categories=[['skaters','points','Body'],['skaters','goals','Góly'],['skaters','assists','Asistence'],['skaters','gamesPlayed','Zápasy'],['goalies','wins','Výhry'],['goalies','shutouts','Čistá konta'],['goalies','gamesPlayed','Zápasy brankáře']];
 const people=new Map(),key=p=>p.id>0?'id:'+p.id:'name:'+String(p.name).trim().toLowerCase();
 for(const [kind,metric,label] of categories){
  const p=c?.[kind]?.[metric]?.[0];
  if(!p||typeof p.name!=='string'||!Number.isInteger(p.value)||p.value<0)continue;
  const k=key(p),v=people.get(k)||{id:p.id,name:p.name,metrics:[],notes:[],role:kind==='goalies'?'Brankář':'Hráč v poli'};
  v.metrics.push({label,value:p.value});people.set(k,v);
 }
 for(const item of h?.legends?.[code]||[]){
  const [name,detail,mark]=item;if(typeof name!=='string'||!name.trim())continue;
  const id=h.portraitIds?.[name],k=key({id,name});
  const match=people.has(k)?k:[...people.keys()].find(q=>people.get(q).name.toLowerCase()===name.toLowerCase());
  const v=people.get(match||k)||{id,name,metrics:[],notes:[],role:'Vybraná osobnost'};
  if(typeof detail==='string'&&detail.trim())v.notes.push(detail);
  if(!v.id&&Number.isInteger(id))v.id=id;
  people.set(match||k,v);
 }
 if(!people.size)return '';
 const incomplete=Object.values(c?.goalieMissingMetrics||{}).some(n=>n>0);
 return '<section class="arena-hall"><div class="arena-hall-heading"><div><small>BANGER · HALL OF FAME</small><h3>Osobnosti klubové historie</h3></div><b>'+people.size+'</b></div><p class="arena-hall-note">Výběr BANGER: lídři dostupných klubových rekordů a doložené osobnosti. Nejde o seznam členů oficiální Síně slávy.</p><div class="arena-hall-grid">'+[...people.values()].map(p=>'<article class="arena-hall-card"><div class="arena-hall-portrait"><span class="arena-hall-monogram" aria-hidden="true">'+esc(p.name.split(/\s+/).map(s=>s[0]).filter(Boolean).slice(0,2).join('').toUpperCase())+'</span>'+historyPortrait(p.id)+'<span class="arena-hall-role">'+esc(p.role)+'</span></div><div class="arena-hall-body"><strong>'+esc(p.name)+'</strong>'+(p.metrics.length?'<div class="arena-hall-metrics">'+p.metrics.map(m=>'<div><small>'+esc(m.label)+'</small><b>'+esc(m.value.toLocaleString('cs-CZ'))+'</b></div>').join('')+'</div>':'')+p.notes.map(note=>'<p class="arena-hall-detail">'+esc(note)+'</p>').join('')+'</div></article>').join('')+'</div><p class="arena-note">Rekordy: základní část · klubová organizace · NHL Records.'+(incomplete?' Některé starší brankářské hodnoty nejsou dostupné.':'')+'</p></section>';
}
function arenaTrophyArt(key){
 const forms={artRoss:'<path d="M12 12 H36 L33 22 Q24 32 15 22Z M20 28 H28 V36 H20Z"/><path d="M13 14 Q3 12 7 22 L15 24 M35 14 Q45 12 41 22 L33 24" fill="none" stroke="#e9ddad" stroke-width="2"/>',presidents:'<path d="M10 7 H38 V32 H10Z"/><path d="M15 12 H33 V27 H15Z" fill="#152b3c"/><circle cx="24" cy="19" r="5"/>',selke:'<path d="M12 11 Q24 3 36 11 L31 28 L24 33 L17 28Z"/><path d="M23 32 H25 V37 H23Z"/>',hart:'<path d="M15 8 Q24 4 33 8 L36 18 Q24 31 12 18Z M20 24 H28 V36 H20Z"/>',jennings:'<path d="M9 10 H39 L34 25 Q24 32 14 25Z M20 30 H28 V36 H20Z"/>'};
 return '<svg class="arena-award-art" viewBox="0 0 48 48" aria-hidden="true"><g fill="#c6a65b" stroke="#f6e8bc" stroke-width=".8">'+(forms[key]||forms.hart)+'<rect x="10" y="36" width="28" height="6" rx="1"/><path d="M14 39 H34" stroke="#fff4d6" opacity=".8"/></g></svg>';
}
function arenaExtraAwards(code,h){
 const sections=Object.entries(h.awards||{}).map(([key,t])=>{const rows=t.rows.filter(p=>p.club===code);if(!rows.length)return '';return '<article class="arena-trophy-card"><div class="arena-trophy-head">'+arenaTrophyArt(key)+'<div><strong>'+esc(t.label)+'</strong><small>'+esc(t.description)+'</small></div></div>'+rows.map(p=>'<div class="arena-trophy-winner">'+(p.name?'<strong>'+esc(p.name)+'</strong>':'')+'<span>'+p.years.slice().sort((a,b)=>a-b).join(' · ')+'</span>'+(p.note?'<small>'+esc(p.note)+'</small>':'')+'</div>').join('')+'<small class="arena-note">'+(t.complete?'Kompletní ročníky '+t.from+'–'+t.through:'Vybraná ověřená ocenění, ne úplný seznam')+'</small></article>'}).filter(Boolean);
 const timeline=h.milestones?.[code]||[];
 return (sections.length?'<h3 class="group-title">Další trofeje a ocenění</h3><div class="arena-trophies">'+sections.join('')+'</div>':'')+(timeline.length?'<h3 class="group-title">Historické milníky</h3><div class="arena-awards">'+timeline.map(p=>'<div class="arena-award"><span class="arena-award-year">'+p.year+'</span><strong>'+esc(p.label)+'</strong></div>').join('')+'</div>':'');
}
// ART 38R8 — local original WebP artwork, SVG fallback retained.
function legacyArtPath(path){return typeof path==='string'&&/^assets\/legacy\/[a-z0-9-]+\.(?:webp|svg)$/.test(path)?path:''}
function arenaRetiredArt(code,h,p){
 const fallback=retiredJersey(code,p);
 const art=(h.jerseyArt?.[code]||[]).find(x=>x.number===p.number&&x.name===p.name);
 const path=legacyArtPath(art?.path);
 return path?'<div class="arena-jersey-art"><div class="arena-art-fallback">'+fallback+'</div><img class="arena-art-overlay" src="'+esc(path)+'" alt="" loading="lazy" decoding="async" width="267" height="300"></div>':'<div class="arena-jersey-art arena-jersey-vector"><div class="arena-art-fallback">'+fallback+'</div></div>';
}
function arenaChampionArt(code,h,years){
 if(!Array.isArray(years)||!years.length)return '';
 const entries=(h.championsArt?.[code]||[]).filter(x=>years.includes(x.year)&&typeof x.captain==='string'&&x.captain.trim()&&legacyArtPath(x.path)).sort((a,b)=>b.year-a.year);
 const art=entries[0],record=h.championCaptains?.[code],latest=Math.max(...years);
 const validRecord=record?.year===latest&&typeof record.captain==='string'&&record.captain.trim();
 const year=art?.year||latest,captain=art?.captain||(validRecord?record.captain:'');
 const stage=art?'<div class="arena-legacy-picture"><img class="arena-champion-photo" src="'+esc(art.path)+'" width="900" height="507" loading="lazy" decoding="async" alt="Umělecká rekonstrukce vítězství Stanley Cupu"></div>':'<div class="arena-champion-stage"><div class="arena-champion-stage-logo">'+logo(code)+'</div><div class="arena-champion-stage-cup"><img src="assets/banger-stanley-cup.svg" alt="" width="90" height="135"></div><div class="arena-champion-stage-year">'+esc(year)+'</div><div class="arena-champion-stage-word">CHAMPIONS</div></div>';
 return '<figure class="arena-champion-art'+(art?(art.kind==='vector'?' arena-champion-vector':' arena-champion-premium'):' arena-champion-symbolic')+'">'+stage+'<figcaption><div class="arena-champion-kicker">BANGER · CHAMPIONS LEGACY</div><div class="arena-champion-title"><strong>'+esc(year)+'</strong><span>STANLEY CUP<br>CHAMPIONS</span></div>'+(captain?'<b>'+esc(captain)+'</b>':'')+'<small>'+(captain?(code==='CGY'&&year===1989?'Spolukapitáni vítězného týmu · ':'Kapitán vítězného týmu · '):'')+(art?(art.kind==='vector'?'Vektorová ilustrace v klubových barvách, nikoli historická fotografie ani replika dresu':'AI ilustrace, nikoli historická fotografie'):'Symbolická klubová grafika, nikoli historická fotografie')+'</small></figcaption></figure>';
}
// ART 38R10A — a distinct heritage treatment for franchises without a Cup.
function arenaFranchiseLegacy(code,h,c){
 if(!Array.isArray(h?.cups?.[code])||h.cups[code].length!==0)return '';
 const leaders=[['Historické body',c?.skaters?.points?.[0]],['Výhry brankářů',c?.goalies?.wins?.[0]]].filter(([,p])=>p&&typeof p.name==='string'&&Number.isInteger(p.value)&&p.value>=0);
 const art=h.franchiseArt?.[code],path=legacyArtPath(art?.path);
 const motifs={BUF:'BLUE & GOLD',CBJ:'UNION SPIRIT',MIN:'NORTH STAR SPIRIT',NSH:'GOLDEN ICE',OTT:'CAPITAL ICE',SEA:'DEEP BLUE',SJS:'TEAL LEGACY',UTA:'MOUNTAIN ICE',VAN:'PACIFIC ICE',WPG:'NORTHERN ICE'};
 return '<article class="arena-franchise-legacy"><div class="arena-franchise-stage'+(path?' arena-franchise-has-art':'')+'">'+(path?'<img class="arena-franchise-photo" src="'+esc(path)+'" width="900" height="507" loading="lazy" decoding="async" alt="Stylizovaná ilustrace klubového dědictví">':'')+'<div class="arena-franchise-overline">BANGER · FRANCHISE LEGACY</div><div class="arena-franchise-emblem">'+logo(code)+'</div><div class="arena-franchise-motif">'+esc(motifs[code]||'CLUB HERITAGE')+'</div><div class="arena-franchise-stripe" aria-hidden="true"></div></div><div class="arena-franchise-caption"><div class="arena-champion-kicker">BANGER · FRANCHISE LEGACY</div><h3>Historie se píše dál</h3><p>Dosud bez Stanley Cupu · dědictví klubové organizace</p>'+(path?'<small class="arena-franchise-art-note">'+(art.kind==='vector'?'Stylizovaná vektorová ilustrace':'Umělecká ilustrace, nikoli historická fotografie')+'</small>':'')+(leaders.length?'<div class="arena-franchise-leaders">'+leaders.map(([label,p])=>'<div class="arena-franchise-leader">'+historyPortrait(p.id)+'<div><small>'+esc(label)+'</small><strong>'+esc(p.name)+'</strong><b>'+esc(p.value.toLocaleString('cs-CZ'))+'</b></div></div>').join('')+'</div><small class="arena-franchise-source">Základní část · dostupné kariérní součty NHL Records</small>':'<small class="arena-franchise-source">Ověřené rekordy se zobrazí po načtení dat.</small>')+'</div></article>';
}
function arenaTrophyImage(h){
 const fallback='<img class="arena-cup-original" src="assets/banger-stanley-cup.svg" alt="" decoding="async">';
 const path=legacyArtPath(h.trophyArt);
 return path?'<div class="arena-trophy-art"><div class="arena-art-fallback">'+fallback+'</div><img class="arena-art-overlay" src="'+esc(path)+'" alt="" loading="lazy" decoding="async" width="300" height="305"></div>':fallback;
}
function arenaLegacyDetails(code,h,c){
 const d=h.details?.[code];
 let out=arenaHallOfFame(code,h,c);
 const selected=h.selectedRecords?.[code];if(selected&&!c?.skaters)out+='<h3 class="group-title">Historická produktivita · vybraná osobnost</h3><div class="arena-record-holder"><strong>'+esc(selected.holder)+'</strong><small>Základní část · klubové součty</small><div class="arena-record-grid">'+selected.records.map(([label,value])=>'<div><b>'+value.toLocaleString('cs-CZ')+'</b><small>'+esc(label)+'</small></div>').join('')+'</div></div>';
 if(d?.records&&!c?.skaters)out+='<h3 class="group-title">Historické rekordy organizace</h3><div class="arena-record-holder"><strong>'+esc(d.holder)+'</strong><small>Rekordy v základní části</small><div class="arena-record-grid">'+d.records.map(([label,value])=>'<div><b>'+value.toLocaleString('cs-CZ')+'</b><small>'+esc(label)+'</small></div>').join('')+'</div></div>';
 out+=historyLeaderboards(c);
 const retired=Array.isArray(c?.retired)?c.retired:Array.isArray(d?.retired)?d.retired.map(([number,name])=>({number,name})):null;
 out+='<h3 class="group-title">Vyřazená čísla dresů</h3><p class="arena-note">Historie organizace podle NHL Records; dresy jsou stylizované zadní pohledy v současných klubových barvách, nikoli historické repliky.</p>'+(retired?retired.length?'<div class="arena-retired-grid">'+retired.map(p=>'<article class="arena-retired" title="'+esc(p.detail||p.name)+'">'+arenaRetiredArt(code,h,p)+'<span>'+esc(p.name)+'</span></article>').join('')+'</div>':empty('Podle NHL Records nejsou uvedena žádná klubová vyřazená čísla.'):empty('Vyřazená čísla zatím nebyla ověřena.'));
 if(d?.honors?.length&&!h.awards?.selke?.rows?.some(p=>p.club===code))out+='<h3 class="group-title">Další doložená ocenění</h3><div class="arena-awards">'+d.honors.map(([award,name,count])=>'<div class="arena-award"><span class="arena-award-year">'+esc(count)+'</span><strong>'+esc(name)+'</strong><small>'+esc(award)+(award==='Frank J. Selke Trophy'?' · 1998, 1999, 2003':'')+'</small></div>').join('')+'</div>';
 return out+arenaExtraAwards(code,h);
}
function clubHistory(code,h,c){
 if(!h?.cups||!Object.hasOwn(h.cups,code))return empty('Historická databáze není dostupná.');
 const years=h.cups[code],winners=h.conn.filter(x=>x[1]===code),base=h.sources.records+code.toLowerCase()+'/records/';
 return (years.length?'<div class="arena-championship">'+arenaChampionArt(code,h,years)+'<div class="arena-cup"><div class="arena-cup-symbol">'+arenaTrophyImage(h)+'</div><div><strong>'+years.length+'</strong><span>Stanley Cup · historie klubu</span><small>Poslední titul: '+years[years.length-1]+'</small></div></div></div>':arenaFranchiseLegacy(code,h,c))+
 (years.length?'<div class="arena-cup-years">'+years.slice().reverse().map(y=>'<span>'+y+'</span>').join('')+'</div>':'')+
 '<p class="arena-note">Tituly do konce sezóny 2025/26 včetně historických názvů stejné organizace.'+(code==='MTL'?' Včetně titulu z roku 1916 před vznikem NHL.':'')+'</p>'+
 '<h3 class="group-title">Conn Smythe Trophy · hráčské úspěchy</h3><p class="arena-note">Nejužitečnější hráč play-off od roku 1965.</p>'+
 (winners.length?'<div class="arena-awards">'+winners.map(([year,team,name,runnerUp])=>'<div class="arena-award"><span class="arena-award-year">'+year+'</span><strong>'+esc(name)+'</strong><small>'+(runnerUp?'Finalista':'Vítěz Stanley Cupu')+'</small></div>').join('')+'</div>':empty('Tento klub nemá držitele Conn Smythe Trophy v uvedeném období.'))+arenaLegacyDetails(code,h,c)+'<details class="arena-history-sources"><summary>Zdroje a metodika historických údajů</summary><p class="arena-note">Historické údaje pocházejí z NHL Records a klubových přehledů. Neúplné žebříčky jsou označeny. Trofej, vítězné scény a dresy jsou vlastní stylizované ilustrace BANGER. Vítězné scény jsou stylizované vektorové nebo AI ilustrace, nikoli autentické fotografie ani historické repliky dresů.</p>'+historyLink(h.sources.cups,'Stanley Cup · NHL')+(h.championsArt?.[code]||[]).filter(x=>years.includes(x.year)).map(x=>historyLink(x.source,'Kapitán vítězného týmu · '+x.year)).join('')+historyLink(h.championCaptains?.[code]?.source,'Vítězní kapitáni · NHL Records')+historyLink(h.sources.conn,'Conn Smythe · NHL')+historyLink(h.sources.records+code.toLowerCase()+'/overview/history','Historie organizace')+historyLink(base+'skater-records/points/most-points-career','Historická produktivita')+historyLink(base+'team-records','Týmové rekordy')+historyLink(h.sources.records+'awards/trophies','Individuální trofeje NHL')+historyLink(h.legendSources?.[code],'Klubové legendy')+historyLink(h.details?.[code]?.source,'Klubová historie')+Object.values(h.awards||{}).filter(t=>t.rows.some(p=>p.club===code)).map(t=>historyLink(t.source,t.label)).join('')+((h.milestones?.[code]||[]).length?historyLink(h.milestoneSource,'Historie NHL'):'')+'</details>';
}
function arenaMatchLists(d,code){
 const byId=new Map();
 for(const g of Object.values(d.scores||{}).flat())if(g.awayTeam?.abbrev===code||g.homeTeam?.abbrev===code)byId.set(String(g.id),g);
 const all=[...byId.values()].sort((a,b)=>a.startTimeUTC.localeCompare(b.startTimeUTC));
 const recent=all.filter(settled).reverse().slice(0,5),live=all.filter(playing),next=all.filter(g=>!settled(g)&&!playing(g)&&Date.parse(g.startTimeUTC)>Date.now()).slice(0,5);
 return {recent,live,next};
}
function arenaMatches(games){
 return games.length?games.map(g=>'<div class="arena-dated-match"><small>'+esc(new Date(g.startTimeUTC).toLocaleDateString('cs-CZ',{timeZone:'Europe/Prague',weekday:'short',day:'numeric',month:'numeric'}))+'</small>'+miniGame(g)+'</div>').join(''):empty('V uloženém období nejsou dostupné zápasy.');
}
function arenaSeasonPlayers(full,code,key,goalie=false){
 const rows=goalie?full?.goalies:full?.skaters;
 return (Array.isArray(rows)?rows:[]).filter(p=>p.team===code&&Number.isFinite(p[key])).sort((a,b)=>b[key]-a[key]||a.name.localeCompare(b.name)).slice(0,3);
}
function arenaPlayerCards(rows,key,label){
 if(!rows.length)return empty('Údaje pro tento klub nejsou dostupné.');
 return '<div class="arena-player-grid">'+rows.map((p,i)=>'<article class="stat-podium" data-place="'+(i+1)+'" style="--club:'+color(p.team)+'"><div class="stat-podium-top"><b>'+(i+1)+'</b>'+logo(p.team)+'</div><div class="stat-podium-face">'+statPortrait(p,rosters)+'</div><strong>'+esc(statName(p))+'</strong><span class="stat-podium-value">'+esc(statValue(p[key],key))+'</span><small>'+esc(label)+'</small></article>').join('')+'</div>';
}
async function arena(d,force=false){
 const code=selected,t=d.standings.find(t=>t.teamAbbrev===code),leagueRank=d.standings.findIndex(t=>t.teamAbbrev===code)+1;
 const view=arenaView;const [hist,records,full]=await Promise.all([loadClubHistory(),view==='history'?loadClubRecords(force):null,view==='players'?seasonData(force):null]);const valid=full?.season===currentSeason()?full:null;
 const matches=arenaMatchLists(d,code),pos=playoffPositions(d.standings).get(code);
 const pts=arenaSeasonPlayers(valid,code,'points'),goalies=arenaSeasonPlayers(valid,code,'wins',true);
 const dates=Object.keys(d.scores||{}).sort(),range=dates.length?dates[0]+' – '+dates[dates.length-1]:'období neuvedeno';
 const control='<div class="lineup-select"><label for="club">Prohlížený klub</label><select id="club">'+d.standings.slice().sort((a,b)=>a.teamName.localeCompare(b.teamName)).map(t=>'<option value="'+esc(t.teamAbbrev)+'" '+(t.teamAbbrev===code?'selected':'')+'>'+esc(t.teamName)+'</option>').join('')+'</select></div>';
 const metric=(label,value,tone='')=>'<div class="arena-metric" data-tone="'+tone+'"><strong>'+esc(value??'–')+'</strong><small>'+esc(label)+'</small></div>';
 const hero='<div class="arena-hero club-hero" style="--club:'+color(code)+'"><div class="club-hero-overline">BANGER · FAN ARENA</div><div class="arena-emblem">'+logo(code)+'</div><h1>'+esc(t?.teamName||code)+'</h1><p>'+esc(t?({Eastern:'Východní konference',Western:'Západní konference'}[conferenceOf(t)]||'NHL')+' · '+({Atlantic:'Atlantická',Metropolitan:'Metropolitní',Central:'Centrální',Pacific:'Pacifická'}[divisionOf(t)]||'')+' divize':'NHL')+'</p><div class="club-hero-summary">'+metric('Body',t?.points)+metric('Místo v NHL',leagueRank||null)+metric('Stanley Cupy',hist?.cups?.[code]?.length)+'</div></div>';
 const actions='<div class="arena-actions"><button data-tab="lineups" data-lineup-target="formations">Formace ↗</button><button data-tab="lineups" data-lineup-target="roster">Soupiska ↗</button><button data-tab="standings">Tabulky ↗</button></div>';
 const stats=t?'<div class="arena-metrics">'+metric('Zápasy',t.gamesPlayed)+metric('Výhry',t.wins,'win')+metric('Prohry',t.losses,'loss')+metric('Prohry po prodl.',t.otLosses,'loss')+metric('Vstřelené góly',t.goalFor)+metric('Inkasované góly',t.goalAgainst)+metric('Rozdíl gólů',Number.isFinite(t.goalFor)&&Number.isFinite(t.goalAgainst)?(t.goalFor-t.goalAgainst>0?'+':'')+(t.goalFor-t.goalAgainst):null)+metric('Body / zápas',t.gamesPlayed>0&&Number.isFinite(t.points)?(t.points/t.gamesPlayed).toFixed(2):null)+metric('Konference',t.conferenceRank||null)+metric('Divize',t.divisionRank||null)+'</div><p class="arena-note">'+(pos?'Průběžná postupová pozice: '+esc(pos.label):'Postupová pozice není označena.')+' · stav k '+esc(lineupDate(d.updatedAt))+'</p>':empty();
 const seasonNote='<p class="arena-note">'+(valid?'Sezóna '+String(valid.season).slice(0,4)+'/'+String(valid.season).slice(4)+' · '+esc(lineupDate(valid.updatedAt)):'Rozšířené sezónní statistiky zatím nejsou dostupné.')+' · pouze hráči s jediným klubem ve zdrojových sezónních součtech; přestupové součty nejsou vydávány za klubové.</p>';
 const seasonContent=()=>section('Bilance sezóny',stats)+(matches.live.length?section('Právě hrané zápasy',arenaMatches(matches.live)):'')+section('Poslední výsledky · '+matches.recent.length+'/5',arenaMatches(matches.recent)+'<p class="arena-note">Dostupné období: '+esc(range)+'.</p>')+section('Nejbližší zápasy · '+matches.next.length+'/5',arenaMatches(matches.next)+'<p class="arena-note">Pouze zápasy v uloženém rozpisu.</p>');
 const playerContent=()=>section('TOP 3 produktivita',seasonNote+arenaPlayerCards(pts,'points','Body'))+section('Kluboví brankáři',arenaPlayerCards(goalies,'wins','Výhry')+'<p class="arena-note">Řazeno podle výher v dostupných sezónních statistikách.</p>')+section('Další kluboví lídři',arenaPlayerCards(arenaSeasonPlayers(valid,code,'goals'),'goals','Góly')+arenaPlayerCards(arenaSeasonPlayers(valid,code,'assists'),'assists','Asistence'));
 return '<div class="club-arena-page" style="--club:'+color(code)+'">'+section('Klubová aréna',control+'<div class="arena-actions"><button type="button" data-set-favorite aria-pressed="'+String(favorite===code)+'">'+(favorite===code?'★ Odebrat oblíbený tým':'☆ Nastavit jako oblíbený tým')+'</button></div><p class="arena-note">Oblíbený tým: '+esc(favorite||'nenastaven')+'</p>')+hero+actions+arenaSwitch()+(view==='players'?playerContent():view==='history'?section('Historie a úspěchy',clubHistory(code,hist,records?.clubs?.[code])):seasonContent())+'</div>';
}

function rosterGroups(t,formations=false){return [['Útočníci',t.forwards,3,'Útok'],['Obránci',t.defense,2,'Obrana'],['Brankáři',t.goalies,0,'']].map(([l,list,size,label])=>{const items=Array.isArray(list)?list:[];const grouped=formations&&size>0&&items.length>0&&items.every(p=>Array.isArray(p)&&p.length===size&&p.every(n=>typeof n==='string'&&n.trim()));return `<h3 class="group-title">${l}</h3>${grouped?`<div class="formation-list">${items.map((p,i)=>`<div class="formation-line"><span class="formation-label">${label} ${i+1}</span><div class="formation-players" style="--formation-cols:${size}">${p.map(n=>`<span>${esc(n)}</span>`).join('')}</div></div>`).join('')}</div>`:`<div class="roster-grid">${items.length?items.map(p=>`<div class="roster-item">${esc(Array.isArray(p)?p.join(' · '):p)}</div>`).join(''):'<p class="roster-empty">Údaje nejsou dostupné.</p>'}</div>`}`}).join('')}
// ART 37 — archived lineups on a lightweight CSS rink, never infer missing lines.
// ART 37R1: match archived spellings only within the selected club.
function lineupPlayerId(name,club){
 const ids=club?.playerIds||{};
 if(Object.hasOwn(ids,name)&&Number.isInteger(ids[name]))return ids[name];
 const normalized=foldStat(name);
 const matches=Object.entries(ids).filter(([n,id])=>foldStat(n)===normalized&&Number.isInteger(id));
 return matches.length===1?matches[0][1]:null;
}
function lineupArchiveStatus(l){
 const rows=[['Zranění uvedení v archivu',l?.injured],['Mimo sestavu v archivu',l?.scratched]];
 return '<div class="lineup-availability"><h3>Další archivní údaje</h3>'+rows.map(([label,value])=>'<div class="lineup-availability-row"><strong>'+label+'</strong><p>'+esc(typeof value!=='string'||!value.trim()?'Neuvedeno':/^none$/i.test(value.trim())?'Žádní uvedení':value)+'</p></div>').join('')+'<p class="lineup-caption">Platí pouze pro uvedenou archivní projekci.</p></div>';
}
function lineupDate(value){
 const t=Date.parse(value);return Number.isFinite(t)?new Date(t).toLocaleString('cs-CZ',{timeZone:'Europe/Prague'}):'datum neuvedeno';
}
let lineupView='formations';
function lineupViewControls(){return '<div class="lineup-switch" role="group" aria-label="Zobrazení sestav">'+[['formations','Formace'],['roster','Soupiska']].map(([key,label])=>'<button type="button" data-lineup-view="'+key+'" aria-pressed="'+(lineupView===key)+'" class="'+(lineupView===key?'active':'')+'">'+label+'</button>').join('')+'</div>'}
function lineupPlayer(name,club,code,verifiedId=null){
 const id=Number.isInteger(verifiedId)&&verifiedId>0?verifiedId:lineupPlayerId(name,club);
 const photo=Number.isInteger(id)?'<img class="lineup-face" data-lineup-team="'+esc(code)+'" loading="lazy" decoding="async" alt="" src="https://assets.nhle.com/mugs/nhl/'+currentSeason()+'/'+esc(code)+'/'+id+'.png">':logo(code,'lineup-face lineup-fallback');
 return '<div class="lineup-player"><div class="lineup-portrait">'+(Number.isInteger(id)?'<span class="lineup-watermark" aria-hidden="true">'+logo(code)+'</span>':'')+photo+'</div><strong>'+esc(name)+'</strong></div>';
}
function lineupArena(archive,club,code){
 const validGroup=(x,n)=>Array.isArray(x)&&x.length===n&&x.every(p=>typeof p==='string'&&p.trim());
 const lines=(label,items,n)=>'<div class="lineup-zone"><h3>'+label+'</h3>'+((Array.isArray(items)?items:[]).map((group,i)=>'<div class="rink-line" data-line="'+(i+1)+'"><span class="rink-line-label">'+(n===3?'Útok ':'Obrana ')+(i+1)+'</span>'+(validGroup(group,n)?'<div class="rink-players" style="--line-size:'+n+'">'+group.map(name=>lineupPlayer(name,club,code)).join('')+'</div>':'<p class="lineup-missing">Neúplná formace v archivu.</p>')+'</div>').join('')||'<p class="lineup-missing">Formace není dostupná.</p>')+'</div>';
 const goalies=(Array.isArray(archive.goalies)?archive.goalies:[]).filter(n=>typeof n==='string'&&n.trim());
 return '<div class="lineup-rink" style="--club:'+color(code)+'"><div class="rink-center-mark" aria-hidden="true">'+logo(code)+'</div>'+lines('Útočné formace',archive.forwards,3)+lines('Obranné dvojice',archive.defense,2)+'<div class="lineup-zone rink-goalies"><h3>Brankáři</h3>'+(goalies.length?'<div class="rink-players" style="--line-size:'+Math.min(2,goalies.length)+'">'+goalies.map(name=>lineupPlayer(name,club,code)).join('')+'</div>':'<p class="lineup-missing">Brankáři nejsou v archivu.</p>')+'<p class="lineup-caption">Bez určení potvrzeného startujícího brankáře.</p></div></div>';
}
function lineupRoster(club,code){
 return [['Útočníci',club?.forwards],['Obránci',club?.defense],['Brankáři',club?.goalies]].map(([label,list])=>'<h3 class="group-title">'+label+'</h3><div class="lineup-roster-grid">'+((Array.isArray(list)?list:[]).filter(n=>typeof n==='string'&&n.trim()).map(name=>lineupPlayer(name,club,code)).join('')||'<p class="lineup-missing">Údaje nejsou dostupné.</p>')+'</div>').join('');
}
function verifiedSpecialUnits(l,club,field,size){
 const units=l?.[field],ids=l?.[field+'PlayerIds'],source=l?.[field+'Source'];
 const key=n=>String(n).normalize('NFKD').toLowerCase().replace(/[^a-z]/g,'');
 const players=new Map();
 for(const role of ['forwards','defense']){
  if(!Array.isArray(club?.[role]))return false;
  for(const name of club[role]){
   const id=club.playerIds?.[name];
   if(typeof name!=='string'||!Number.isInteger(id)||id<=0)continue;
   const k=key(name);if(!players.has(k))players.set(k,new Set());players.get(k).add(id);
  }
 }
 return Array.isArray(units)&&units.length===2&&Array.isArray(ids)&&ids.length===2&&source?.status==='undated_projection'&&units.every((u,i)=>Array.isArray(u)&&u.length===size&&Array.isArray(ids[i])&&ids[i].length===size&&new Set(ids[i]).size===size&&u.every((name,j)=>typeof name==='string'&&name.trim()&&Number.isInteger(ids[i][j])&&ids[i][j]>0&&players.get(key(name))?.size===1&&players.get(key(name)).has(ids[i][j])));
}
function specialTeamsView(l,club,code){
 const groups=[['powerplay','Přesilovka','PP',5],['penaltykill','Oslabení','PK',4]];
 return section('Speciální formace',groups.map(([field,label,prefix,size])=>{
  const units=l?.[field],ids=l?.[field+'PlayerIds'],source=l?.[field+'Source'];
  const valid=verifiedSpecialUnits(l,club,field,size);
  return '<div class="lineup-archive-note"><strong>'+label+'</strong>'+ (valid?'<p>Projekce · datum publikace neověřeno · získáno '+esc(lineupDate(source.retrievedAt))+'</p>'+units.map((u,i)=>'<div class="rink-line"><span class="rink-line-label">'+prefix+(i+1)+'</span><div class="rink-players" style="--line-size:'+size+'">'+u.map((name,j)=>lineupPlayer(name,club,code,ids[i][j])).join('')+'</div></div>').join(''):'<p>Ověřené jednotky nejsou dostupné.</p>')+'</div>';
 }).join(''));
}
// Historical shift overlaps are separate from projected special teams.
let historicalUnits=null,historicalUnitsPending=null;
async function historicalUnitsData(force=false){
 if(historicalUnits&&!force)return historicalUnits;
 if(historicalUnitsPending)return historicalUnitsPending;
 historicalUnitsPending=(async()=>{
  try{
   const data=await request('data/historical-special-teams.json');
   if(data?.mode!=='historical_regulation_5v4_shift_overlap'||data.totalTeams!==32||!data.teams||Object.keys(data.teams).length!==32||!Number.isFinite(Date.parse(data.generatedAt))||Date.parse(data.generatedAt)>Date.now()+120000||(historicalUnits&&Date.parse(data.generatedAt)<Date.parse(historicalUnits.generatedAt)))throw Error('Invalid historical snapshot');
   historicalUnits=data;
  }catch{}
  return historicalUnits;
 })();
 try{return await historicalUnitsPending}finally{historicalUnitsPending=null}
}
function validHistoricalGroup(group,size,total){
 return Boolean(group&&Number.isInteger(total)&&total>=10&&total<=3600&&Number.isInteger(group.seconds)&&group.seconds>=10&&group.seconds<=total&&Array.isArray(group.playerIds)&&group.playerIds.length===size&&group.playerIds.every(id=>Number.isSafeInteger(id)&&id>0)&&new Set(group.playerIds).size===size&&Array.isArray(group.names)&&group.names.length===size&&group.names.every(n=>typeof n==='string'&&n.trim()));
}
function historicalSpecialTeamsView(report,code){
 const title='Historické kombinace z posledního utkání';
 const record=report?.teams?.[code];
 if(report?.mode!=='historical_regulation_5v4_shift_overlap'||!record?.available||!Number.isSafeInteger(record.gameId)||record.gameId<=0||!Number.isFinite(Date.parse(record.startTimeUTC))||Date.parse(record.startTimeUTC)>Date.now())return section(title,'<p class="lineup-caption">Historická data zatím nejsou k dispozici.</p>');
 const clockText=n=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
 const header='<div class="lineup-archive-note"><strong>ODEHRANÉ UTKÁNÍ · '+esc(lineupDate(record.startTimeUTC))+'</strong><p>Výpočet z oficiálních střídání NHL. Pouze 5 na 4 a 4 na 5 v základní hrací době; nejde o oficiální PP1/PP2 ani budoucí sestavu. Společný čas je odhad z překryvu střídání.</p></div>';
 const body=[['powerplay','5 na 4',5],['penaltykill','4 na 5',4]].map(([field,label,size])=>{
  const data=record[field];
  const groups=Array.isArray(data?.combinations)?data.combinations.filter(g=>validHistoricalGroup(g,size,data.observedSeconds)).slice(0,5):[];
  return '<div class="lineup-archive-note"><strong>'+label+'</strong>'+ (groups.length?groups.map((g,i)=>'<div class="rink-line"><span class="rink-line-label">Kombinace '+(i+1)+' · '+esc(clockText(g.seconds))+'</span><div class="rink-players" style="--line-size:'+size+'">'+g.names.map((name,j)=>lineupPlayer(name,null,code,g.playerIds[j])).join('')+'</div></div>').join(''):'<p>Žádná dostatečně doložená kombinace.</p>')+'</div>';
 }).join('');
 return section(title,header+body);
}
async function rosterPage(d,force=false){
 const selected=lineupClub;
 const [r,archive,historical]=await Promise.all([rosterData().catch(()=>({teams:{}})),lineupData(force).catch(()=>({teams:{}})),historicalUnitsData(force)]);
 const club=Object.entries(r.teams||{}).find(([,t])=>t.abbrev===selected);
 const team=d.standings.find(t=>t.teamAbbrev===selected);
 const key=club?.[0]||standingsShortNames[selected]?.toLowerCase();
 const l=key&&archive.teams?.[key],roster=club?.[1];
 const controls='<div class="lineup-select"><label for="club">Vyber klub</label><select id="club">'+d.standings.slice().sort((a,b)=>a.teamName.localeCompare(b.teamName)).map(t=>'<option value="'+esc(t.teamAbbrev)+'" '+(t.teamAbbrev===selected?'selected':'')+'>'+esc(t.teamName)+'</option>').join('')+'</select></div><div class="lineup-hero" style="--club:'+color(selected)+'">'+logo(selected)+'<div><small>LINEUP ARENA</small><h2>'+esc(team?.teamName||selected)+'</h2><p>Formace a soupisky NHL</p></div></div>';
 const source=l?.source==='https://www.nhl.com/news/nhl-lineup-projections-2026-27-season'?'<a class="lineup-source" href="'+esc(l.source)+'" target="_blank" rel="noopener noreferrer">Zdroj: NHL ↗</a>':'';
 const archiveNote='<div class="lineup-archive-note"><div class="lineup-archive-top"><strong>ARCHIVNÍ PROJEKCE</strong>'+source+'</div><span>'+(l?.publishedAt?'Publikováno: ':'Archiv stažen: ')+esc(lineupDate(l?.publishedAt||archive.fetchedAt))+'</span><p>Není aktuální ani potvrzená pro dnešní zápas.</p></div>';
 const content=lineupView==='roster'?section('Uložená soupiska','<p class="section-sub">Stav k '+esc(lineupDate(roster?.updatedAt||r.fetchedAt))+' · bez přiřazení do formací</p>'+(roster?lineupRoster(roster,selected):empty('Soupiska není dostupná.'))):section('Formace na ledě',l?archiveNote+lineupArena(l,roster,selected)+lineupArchiveStatus(l)+specialTeamsView(l,roster,selected):empty('Archivní sestava tohoto klubu není dostupná. Soupisku lze zobrazit přepínačem výše; nenahrazuje formace.'));
 return '<div class="lineup-page" style="--club:'+color(selected)+'">'+section('Sestavy NHL',controls+lineupViewControls())+content+(lineupView==='formations'?historicalSpecialTeamsView(historical,selected):'')+'</div>';
}
async function news(force=false){const d=await newsData(force);return section('▤ NHL Novinky',`<p class="section-sub">Archivní články z oficiálního webu NHL · ${esc(d.updatedAt||'')}</p><div class="filters">${chip('🇨🇿 Česky','data-lang="cs"',lang==='cs')}${chip('🌐 English','data-lang="en"',lang==='en')}</div>`+ (newsOrder(safeNews(d).filter(a=>a.language===lang)).map(newsCard).join('')||empty()))}

let renderedStamp='',renderedDay='',viewBusy=0,refreshBusy=false,lastInteraction=0;
panel.addEventListener('pointerdown',()=>{lastInteraction=Date.now()},{passive:true});
panel.addEventListener('pointerup',()=>{lastInteraction=Date.now()},{passive:true});
panel.addEventListener('touchmove',()=>{lastInteraction=Date.now()},{passive:true});
// Do not rebuild live cards during native scrolling, including momentum.
window.addEventListener('scroll',()=>{lastInteraction=Date.now()},{passive:true});
function refreshBlocked(){
  return document.hidden||Date.now()-lastInteraction<2500||Boolean(document.querySelector('dialog[open],.analysis-panel'))||
    Boolean(panel.querySelector('details[open]'))||
    Boolean(document.activeElement?.closest?.('input,select,textarea,[contenteditable]'))||
    Boolean(window.getSelection?.()?.toString());
}
// Roster directory only: no inference of a future starting goalie.
let goalieClub='all';
function verifiedGoalieRows(catalog,roster){
 const teams=Object.values(roster?.teams||{}),counts=new Map();
 for(const p of catalog?.goalies||[])if(Number.isSafeInteger(p?.playerId))counts.set(p.playerId,(counts.get(p.playerId)||0)+1);
 return (catalog?.goalies||[]).filter(p=>{
  if(!p||!Number.isSafeInteger(p.playerId)||p.playerId<=0||counts.get(p.playerId)!==1||typeof p.name!=='string'||!p.name.trim()||!Object.hasOwn(colors,p.team))return false;
  const matching=teams.filter(t=>t?.abbrev===p.team);
  return matching.length===1&&Array.isArray(matching[0].goalies)&&matching[0].goalies.includes(p.name)&&matching[0].playerIds?.[p.name]===p.playerId;
 }).sort((a,b)=>a.team.localeCompare(b.team)||a.name.localeCompare(b.name));
}
function goalieCatalogView(catalog,roster,filter='all'){
 const rows=verifiedGoalieRows(catalog,roster),codes=Object.keys(colors).sort();
 const controls='<div class="lineup-select"><label for="goalie-club">Vyber klub</label><select id="goalie-club"><option value="all" '+(filter==='all'?'selected':'')+'>Všechny kluby</option>'+codes.map(code=>'<option value="'+esc(code)+'" '+(filter===code?'selected':'')+'>'+esc(code)+'</option>').join('')+'</select></div>';
 const groups=codes.filter(code=>filter==='all'||filter===code).map(code=>{
  const players=rows.filter(p=>p.team===code);
  return '<section class="goalie-club-card" data-goalie-team="'+code+'" style="--club:'+color(code)+'"><div class="lineup-hero">'+logo(code)+'<div><small>KLUBOVÁ SOUPISKA</small><h2>'+esc(code)+'</h2><p>'+players.length+' brankářů</p></div></div><div class="goalie-card-grid">'+(players.map(p=>'<div data-goalie-id="'+p.playerId+'">'+lineupPlayer(p.name,null,code,p.playerId)+'</div>').join('')||empty('Ověřený brankář není dostupný.'))+'</div></section>';
 }).join('');
 const note='<p class="section-sub">Klubové soupisky · '+esc(lineupDate(catalog.updatedAt))+' · '+rows.length+' ověřených identit · '+new Set(rows.map(p=>p.team)).size+'/32 klubů. Údaj neoznačuje startujícího brankáře.</p>';
 return '<div class="lineup-page goalie-directory">'+section('Brankáři NHL',note+controls,'<button data-refresh>Obnovit</button>',true)+'<div class="goalie-directory-grid">'+groups+'</div></div>';
}
async function goalieDirectory(force=false){
 const [catalog,roster]=await Promise.all([request('nhl_goalies.json'),rosterData(force)]);
 if(!Array.isArray(catalog?.goalies)||!Number.isFinite(Date.parse(catalog.updatedAt))||Date.parse(catalog.updatedAt)>Date.now()+120000||!roster?.teams)throw Error('Neplatný zdroj brankářů');
 return goalieCatalogView(catalog,roster,goalieClub);
}
// BANGER 10C: use the common match list in the native fan route.

// Read-only research snapshot, pinned to research branch commit. Not live monitoring.
const researchSnapshot={"sourceCommit":"53a74c60b95a8e35375ba531aeda8f27f105b7ce","asOf":"2026-12-12","frozenAt":"2026-12-12T16:43:32Z","training":928,"excluded":3174,"frozenModels":["M0","M1","M2","M3"],"policy":{"weeks":16,"minimumGames":400,"minimumWeeks":12,"marginGain":0.02,"maxScoreHarm":0.01,"goalieCoefficient":0.025},"periods":[{"year":2025,"n":928,"possible":1308,"rows":[{"name":"M0","score":1.3797137431801163,"margin":2.2435344827586206,"winner":null,"calls":0},{"name":"M1","score":1.400164728222365,"margin":2.181218194961151,"winner":0.5517241379310345,"calls":928},{"name":"M2","score":1.3918184006251286,"margin":2.1561325256664903,"winner":0.5754310344827587,"calls":928},{"name":"M3","score":1.3870342296705362,"margin":2.147022879435792,"winner":0.5743534482758621,"calls":928},{"name":"M4","score":1.390032289274256,"margin":2.152843000559561,"winner":0.5549568965517241,"calls":928}]},{"year":2026,"n":173,"possible":510,"rows":[{"name":"M0","score":1.4614871935419573,"margin":2.2716763005780347,"winner":null,"calls":0},{"name":"M1","score":1.4503968630349948,"margin":2.191975054214267,"winner":0.5838150289017341,"calls":173},{"name":"M2","score":1.4603301417619408,"margin":2.1038043042323373,"winner":0.6069364161849711,"calls":173},{"name":"M3","score":1.4628583910067365,"margin":2.1035868025831665,"winner":0.6069364161849711,"calls":173},{"name":"M4","score":1.492158209505914,"margin":2.1611006865991773,"winner":0.5722543352601156,"calls":173}]}],"rehearsal":{"activeAtSnapshot":false,"previewGames":2,"goalieRejected":2,"comparable42":0,"observedFinals":513},"goalie":{"required":116,"confirmed":61,"missing":55}};
function researchCenter(){
 const s=researchSnapshot,fmt=(n,d=3)=>n==null?'—':Number(n).toLocaleString('cs-CZ',{minimumFractionDigits:d,maximumFractionDigits:d});
 const table=p=>'<h4>Sezóna '+p.year+'/'+String(p.year+1).slice(-2)+' · '+p.n+' z '+p.possible+' zápasů</h4><div class="research-table-wrap"><table><thead><tr><th>Model</th><th>MAE skóre</th><th>MAE rozdílu</th><th>Vítěz</th></tr></thead><tbody>'+p.rows.map(r=>'<tr><td>'+r.name+'</td><td>'+fmt(r.score)+'</td><td>'+fmt(r.margin)+'</td><td>'+(r.winner===null?'—':fmt(r.winner*100,1)+' %')+'</td></tr>').join('')+'</tbody></table></div>';
 const fold=(title,body)=>'<details class="research-fold"><summary>'+title+'</summary><div class="research-body">'+body+'</div></details>';
 const src='https://github.com/petrmalatnhl19/banger-nhl-live/blob/'+s.sourceCommit+'/factor_lab/';
 return '<section class="research-center" id="fan-research-center" aria-label="CORE 4.3 Research Center"><h3>🔬 CORE 4.3 · Výzkumné centrum</h3><p class="research-label">Výzkum · mimo produkci</p><p>Datovaný snímek: 12. 12. 2026. Nejde o živý monitoring ani nové ověřené výsledky.</p>'+
 fold('Factor Lab · retrospektivní výsledky', '<p>Společné vzorky jednotlivých období. M0: ligový průměr; M1: domácí prostředí a Elo; M2: navíc 5v5 xGF/xGA; M3: navíc odpočinek; M4: navíc střely.</p>'+s.periods.map(table).join('')+'<p>Menší MAE je lepší. M0 nemá rozhodnou predikci vítěze. M2 je kandidát pro rozdíl skóre, stabilní zlepšení jednotlivých skóre není doloženo.</p><a href="'+src+'parsimonious_research_2026-12-12.md" target="_blank" rel="noopener noreferrer">Zdroj retrospektivního výzkumu</a>')+
 fold('Goalie Intelligence · dostupnost důkazů','<p>Historický audit: '+s.goalie.confirmed+' / '+s.goalie.required+' doložených finálních stavů; chybí '+s.goalie.missing+'. Koeficient '+fmt(s.policy.goalieCoefficient)+' zůstává zmrazený.</p><p>Zkouška sběru: '+s.rehearsal.goalieRejected+' odmítnuté brankářské pokusy z '+s.rehearsal.previewGames+' (chybějící předzápasové pozorování startéra).</p>')+
 fold('Shadow Validation · zmrazená metodika','<p>M0–M3 · '+s.training+' tréninkových utkání · '+s.excluded+' předem vyloučených ID.</p><p>Plán: '+s.policy.weeks+' týdnů, nejméně '+s.policy.minimumGames+' způsobilých utkání a '+s.policy.minimumWeeks+' týdenních bloků. Cíl M2 proti M1: snížení MAE rozdílu nejméně '+fmt(s.policy.marginGain,2)+' gólu, celý 95% týdenní interval pod nulou. Povolené zhoršení MAE skóre nejvýše '+fmt(s.policy.maxScoreHarm,2)+'.</p><a href="'+src+'shadow_09_operations.md" target="_blank" rel="noopener noreferrer">Metodika a podmínky kampaně</a>')+
 fold('Research Monitor · poslední doložená zkouška','<p>K 12. 12. kampaň neaktivní; aktuální stav exekutoru neověřen. '+s.rehearsal.previewGames+' pilotní zápasy byly vyloučeny z validace. '+s.rehearsal.comparable42+' časově srovnatelných CORE 4.2 predikcí v této zkoušce.</p><p>Živé počty se nezobrazují, dokud není dostupný schválený report kampaně.</p><a href="'+src+'shadow_09_live_rehearsal_2026-12-12.json" target="_blank" rel="noopener noreferrer">Zdroj zkoušky sběru</a>')+
 fold('Production Readiness · podmínky','<p>Produkční povýšení není doloženo. Nutná nezávislá budoucí validace, dostatečný vzorek a časově srovnatelné důkazy. Žádné automatické přepínání CORE 4.2.</p><p>Kalibrace pravděpodobností zůstává odložena.</p>')+'</section>';
}
function analystMatches(d){
 const dates=[today(),shift(today(),1)];
 const items=dates.flatMap(day=>(d.scores[day]||[]).map(g=>({...g,analysisDate:day})));
 const list=items.length?BangerAnalystListView.matches(items,esc,code=>'https://assets.nhle.com/logos/nhl/svg/'+encodeURIComponent(code)+'_dark.svg'):BangerAnalystListView.empty();
 return '<div id="fan-core-performance"></div>'+section('Rozšířené statistiky NHL','<p class="section-sub">Žebříčky, srovnání a pokročilé ukazatele NHL a MoneyPuck.</p><div class="analyst-tools-grid">'+[['attack','🎯','Útok'],['defense','🛡️','Obrana'],['goalies','🥅','Brankáři'],['special','⚡','Speciální týmy'],['xg','📈','xG analytika'],['teams','🏆','Týmy']].map(([key,icon,label])=>'<button type="button" data-analytics-section="'+key+'"><span aria-hidden="true">'+icon+'</span>'+esc(label)+'</button>').join('')+'</div><button class="analyst-tools-open" type="button" data-tab="advanced">Otevřít rozšířené statistiky ›</button>')+section('Analýza zápasů NHL','<p class="section-sub">Dnes a zítra · vlastní publikovaný rozpis</p><div class="fan-analyst-view">'+list+'</div>')+researchCenter();
}
// PERFORMANCE 14B experiment: load only the optional expanded-statistics view.
let expandedStatsPending=null,advancedEntrySection=null;
async function loadExpandedStats(){
  if(window.BangerExpandedStats)return window.BangerExpandedStats;
  if(expandedStatsPending)return expandedStatsPending;
  const pending=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='expanded-stats.js?v=analytics-dashboard-01';
    const fail=()=>{script.remove();reject(Error('Rozšířené statistiky se nepodařilo načíst.'))};
    script.onload=()=>window.BangerExpandedStats?resolve(window.BangerExpandedStats):fail();
    script.onerror=fail;
    document.head.appendChild(script);
  });
  expandedStatsPending=pending;
  try{return await pending}finally{if(expandedStatsPending===pending)expandedStatsPending=null}
}
async function show(force=false,quiet=false){
  const id=++seq,view=tab;viewBusy=id;
  const rosterLoad=view==='home'&&!rosters?rosterData().catch(()=>null):null;
  const newsLoad=view==='home'&&(force||!articles||Date.now()-newsLast>=300000)?newsData(force).catch(()=>null):null;
  if(!quiet)panel.innerHTML='<div class="loading">Načítám NHL data…</div>';
  $('#masthead').classList.toggle('hero',view==='home');
  try{
    let html,d,expandedModule;
    if(view==='goalies')html=await goalieDirectory(force);
    else if(view==='news')html=await news(force);
    else if(view==='stats'){d=await data(force);const [full,r]=await Promise.all([seasonData(force),rosterData().catch(()=>null)]);html=stats(d,full,r)}
    else if(view==='arena'){d=await data(force);html=await arena(d,force)}
    else if(view==='lineups'){d=await data(force);html=await rosterPage(d,force)}
    else if(view==='advanced'){expandedModule=await loadExpandedStats();html='<button type="button" data-tab="analyst">← Analytika</button><div id="fan-expanded-status" class="section-sub" role="status"></div><section id="fan-expanded-stats" class="section"></section>';}
    else if(view==='analyst'){d=await data(force);html=analystMatches(d)}
    else{d=await data(force);html=await ({home,games,stats,arena,lineups:rosterPage}[view]||home)(['home','games'].includes(view)?scoreboardView(d):d)}
    if(id===seq){
      if(quiet&&refreshBlocked())return;
      const scroll=window.scrollY;
      const retainedCore=quiet&&view==='analyst'?panel.querySelector('#corePerformancePanel'):null;
      panel.innerHTML=html;renderedStamp=d?.updatedAt||'';renderedDay=today();renderedLiveKey=liveKey();
      if(view==='advanced'){expandedModule.mount($('#fan-expanded-stats'),{status:$('#fan-expanded-status'),active:()=>tab==='advanced',favorite:()=>favorite,section:advancedEntrySection});advancedEntrySection=null;}
      if(view==='analyst'){
        const target=$('#fan-core-performance');
        if(retainedCore&&target)target.appendChild(retainedCore);
        else window.BangerCorePerformanceView?.mount(target);
      }
      if(quiet)window.scrollTo(0,scroll);
      if(view==='home'){
        if(rosterLoad&&!rosters)rosterLoad.then(r=>{if(r)patchHomePart(id,'leaders',homeLeaders(d,r))});
        if(newsLoad){const displayed=articles;newsLoad.then(n=>{if(n&&n!==displayed)patchHomePart(id,'news',homeNews(n));else if(!n&&!displayed)patchHomePart(id,'news',empty('Novinky nejsou momentálně dostupné.'))})}
      }
    }
  }catch(e){if(id===seq&&!quiet)panel.innerHTML=section('Data nejsou dostupná',empty(e.message)+'<button data-refresh>Obnovit</button>')}
  finally{if(viewBusy===id){viewBusy=0;if(!quiet)void refreshLiveScores()}}
}
async function refreshVisible(){
  updateSourceLabel();
  if(refreshBusy||viewBusy||refreshBlocked()||!['home','games','arena','analyst'].includes(tab))return;
  refreshBusy=true;const id=seq,view=tab;
  try{
    const d=await data(true);
    if(id!==seq||view!==tab||viewBusy||refreshBlocked())return;
    if(d.updatedAt!==renderedStamp||today()!==renderedDay)await show(false,true);
  }catch{}finally{refreshBusy=false}
}
setInterval(refreshVisible,60000);
setInterval(refreshLiveScores,LIVE_POLL_MS);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){refreshVisible();refreshLiveScores()}});

// Optional compatibility link only. Normal fan navigation never redirects to classic.
const classicCompat=$('[data-classic-compat]');
if(classicCompat&&localDataOnly){
 const url=new URL(classicCompat.href,location.href);
 url.searchParams.set('data','local');
 classicCompat.href=url.href;
}
async function openNativeAnalysis(id,opener){
 if(!/^\d{6,12}$/.test(String(id)))return;
 try{
  await BangerAnalystReport.open(id,opener,{app:$('#fan-app'),get,teamApi});
 }catch(error){
  BangerAnalystReport.close();
  const notice=document.createElement('p');
  notice.className='section-sub';notice.setAttribute('role','status');
  notice.textContent='Rozbor se nepodařilo otevřít. Zkus to znovu.';
  const card=opener.closest('.analyst-list-card');
  if(card&&!card.querySelector('[role="status"]'))card.appendChild(notice);
  console.warn('Analyst view unavailable',error);
 }
}
const fanRoutes=new Set(['arena','home','games','stats','standings','lineups','analyst','advanced','goalies','news']);
function nav(t,recordHistory=true){if(!fanRoutes.has(t))return;BangerAnalystReport.close();const route=t;if(recordHistory&&location.hash!=='#'+route)history.pushState(null,'','#'+route);if(t==='standings'){stat='standings';t='stats'}else if(t==='stats')stat='players';tab=t;document.querySelectorAll('#nav button').forEach(b=>{const active=b.dataset.tab===(tab==='advanced'?'analyst':tab);b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});window.scrollTo(0,0);show()}

window.addEventListener('hashchange',()=>{const route=location.hash.slice(1)||'home';if(fanRoutes.has(route))nav(route,false)});

// ART 35 — SWIPE NAVIGATION. Follow the actual order of the bottom navigation.
// Do not intercept vertical scrolling, nested horizontal scrollers or native controls.
function swipeTab(order,current,dx,dy,elapsed){
  if(elapsed<0||elapsed>1400||Math.abs(dx)<70||Math.abs(dy)>65||Math.abs(dx)<1.6*Math.abs(dy))return null;
  const i=order.indexOf(current);
  return i<0?null:order[i+(dx<0?1:-1)]||null;
}
function installSwipeNavigation(){
  let start=null;
  const blocked='input,select,textarea,label,summary,details,a,[contenteditable],.table-wrap,.date-rail,.table-controls,.control-line,.filters,[data-no-swipe],dialog,button:not(.match-row):not(.mc-open)';
  const modalOpen=()=>Boolean(document.querySelector('dialog[open],.analysis-panel'));
  panel.addEventListener('touchstart',e=>{
    start=null;
    if(e.touches.length!==1||modalOpen()||e.target.closest?.(blocked))return;
    const t=e.touches[0];
    // Reserve the physical screen edges for Android/iOS navigation gestures.
    if(t.clientX<24||t.clientX>window.innerWidth-24)return;
    start={id:t.identifier,x:t.clientX,y:t.clientY,at:e.timeStamp,tab};
  },{passive:true});
  panel.addEventListener('touchmove',e=>{
    if(!start)return;
    if(e.touches.length!==1){start=null;return}
    const t=e.touches[0];
    if(t.identifier!==start.id){start=null;return}
    const dx=Math.abs(t.clientX-start.x),dy=Math.abs(t.clientY-start.y);
    if(dy>20&&dy>dx){start=null}
  },{passive:true});
  panel.addEventListener('touchcancel',()=>{start=null},{passive:true});
  panel.addEventListener('touchend',e=>{
    const s=start;start=null;
    if(!s||e.touches.length||s.tab!==tab||modalOpen())return;
    const t=Array.from(e.changedTouches).find(t=>t.identifier===s.id);
    if(!t)return;
    const order=Array.from(document.querySelectorAll('#nav button[data-tab]'),b=>b.dataset.tab);
    const next=swipeTab(order,tab,t.clientX-s.x,t.clientY-s.y,e.timeStamp-s.at);
    if(!next)return;
    if(e.cancelable)e.preventDefault();
    nav(next);
  },{passive:false});
}
installSwipeNavigation();
document.addEventListener('click',e=>{const b=e.target.closest('button,a[data-tab]');if(!b)return;const d=b.dataset;if(d.publicGameId&&['home','games'].includes(tab)){e.preventDefault();openPublicFanDetail(d.publicGameId)}else if(tab==='analyst'&&['attack','defense','goalies','special','xg','teams'].includes(d.analyticsSection)){e.preventDefault();advancedEntrySection=d.analyticsSection;nav('advanced')}else if(d.tab){e.preventDefault();if(d.tab==='advanced')advancedEntrySection=null;if(d.tab==='lineups'&&['formations','roster'].includes(d.lineupTarget)){lineupView=d.lineupTarget;if(tab==='arena')lineupClub=selected}nav(d.tab)}else if(d.analyze&&tab==='analyst'&&b.closest('.fan-analyst-view'))openNativeAnalysis(d.analyze,b);else if(d.game&&tab==='analyst'&&b.closest('.fan-analyst-view'))openMatch(d.game);else if(d.setFavorite!==undefined&&tab==='arena')toggleFavorite();else if(d.refresh!==undefined)show(true);else if(tab==='arena'&&arenaViews.some(([k])=>k===d.arenaView)){arenaView=d.arenaView;show()}else if(['formations','roster'].includes(d.lineupView)&&tab==='lineups'){lineupView=d.lineupView;show()}else if(d.gameDay){date=d.gameDay;filter='all';nav('games')}else if(d.date){date=d.date;filter='all';show()}else if(d.step){date=shift(date,Number(d.step));filter='all';show()}else if(d.filter){filter=d.filter;show()}else if(d.stat){stat=d.stat;term='';statPosition='all';rankDirection=null;statsLimit=30;show()}else if(d.statPosition){statPosition=d.statPosition;statsLimit=30;show()}else if(d.teamGroup){teamGroup=d.teamGroup;show()}else if(d.rankSort){const k=d.rankSort;rankDirection=rankBy===k?(sortDirection(k)==='asc'?'desc':'asc'):defaultDirection(k);rankBy=k;statsLimit=30;show()}else if(d.statsMore!==undefined){statsLimit+=30;show()}else if(d.search!==undefined){term=$('#search')?.value||'';statsLimit=30;show()}else if(d.lang){lang=d.lang;show()}});
document.addEventListener('change',e=>{const t=e.target;if(t.id==='date'){date=t.value;filter='all';show()}else if(t.id==='rank-by'){rankBy=t.value;rankDirection=null;statsLimit=30;show()}else if(t.id==='goalie-club'){goalieClub=t.value;show()}else if(t.id==='club'&&validClub(t.value)){if(tab==='lineups'){lineupClub=t.value;try{localStorage.setItem(LINEUP_VIEW_KEY,lineupClub)}catch{}}else if(tab==='arena'){selected=t.value;try{localStorage.setItem(ARENA_VIEW_KEY,selected)}catch{}}show()}});
document.addEventListener('load',e=>{if(e.target instanceof HTMLImageElement&&e.target.classList.contains('news-photo')&&e.target.naturalWidth>0)e.target.classList.add('news-photo-ready')},true);
document.addEventListener('error',e=>{if(e.target instanceof HTMLImageElement&&e.target.classList.contains('news-photo'))e.target.remove()},true);
document.addEventListener('error',e=>{if(!(e.target instanceof HTMLImageElement))return;const img=e.target;if(img.classList.contains('arena-champion-photo'))img.closest('.arena-champion-art')?.remove();else if(img.classList.contains('arena-art-overlay')){img.parentElement?.classList.remove('art-ready');img.remove()}else if(img.classList.contains('arena-cup-photo')||img.classList.contains('arena-legacy-face'))img.remove()},true);
document.addEventListener('load',e=>{if(e.target instanceof HTMLImageElement&&e.target.classList.contains('arena-art-overlay'))e.target.parentElement?.classList.add('art-ready')},true);
document.addEventListener('error',e=>{const img=e.target;if(!(img instanceof HTMLImageElement)||!img.classList.contains('lineup-face'))return;const code=img.dataset.lineupTeam;if(!code)return;delete img.dataset.lineupTeam;if(Object.hasOwn(colors,code)){img.classList.add('lineup-fallback');img.parentElement?.querySelector('.lineup-watermark')?.remove();img.src='https://assets.nhle.com/logos/nhl/svg/'+code+'_dark.svg'}},true);
document.addEventListener('keydown',e=>{if(e.target.id==='search'&&e.key==='Enter'){term=e.target.value;statsLimit=30;show()}});
const initialRoute=location.hash.slice(1);
if(fanRoutes.has(initialRoute))nav(initialRoute,false);
else show();
