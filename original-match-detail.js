/* Existing original BANGER match detail: extracted verbatim from classic.html.
 * Stage GAME CENTER 01A: original host retained; native host integration follows validation.
 */
function createBangerOriginalMatchDetail({$,safe,state,dashClubColor,teamLogo,get,bangerDetailNavigation,document,window,location}) {
let bangerVideoRefresh=null;
let bangerDetailRequestId=0;
let bangerActiveDetailGameId=null;
function bangerIsCurrentDetail(gameId,rootId,root){return String(bangerActiveDetailGameId)===String(gameId)&&!$('liveArena').classList.contains('hidden')&&(!rootId||$(rootId)===root)}
// GAME CENTER 07 — official goal data, presentation only.
function nativeGoalCount(n){return n===1?'1 gól':n>=2&&n<=4?n+' góly':n+' gólů'}
function nativeGoalPortrait(g,d,team){
 const id=g?.playerId,season=d?.season;
 if(!Number.isSafeInteger(id)||id<=0||!Number.isSafeInteger(season)||!/^\d{8}$/.test(String(season))||!['awayTeam','homeTeam'].some(k=>d[k]?.abbrev===team)||!/^[A-Z]{3}$/.test(team))return '';
 const url='https://assets.nhle.com/mugs/nhl/'+season+'/'+team+'/'+id+'.png';
 return '<img src="'+safe(url)+'" alt="" width="50" height="50" loading="lazy" decoding="async" data-goal-portrait>';
}
// GAME CENTER 07B — metadata from the official scoring feed and same-game roster.
function nativeGoalWinner(d){
 if(!['FINAL','OFF'].includes(d?.gameState)||!['REG','OT'].includes(d.periodDescriptor?.periodType))return null;
 const a=d.awayTeam?.score,b=d.homeTeam?.score;
 if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<0||b<0||a===b)return null;
 const win=a>b?'awayTeam':'homeTeam',threshold=Math.min(a,b)+1;
 const periods=d.summary?.scoring;
 if(!Array.isArray(periods))return null;
 let away=0,home=0,candidate=null,lastPeriod=0;
 for(const p of periods){
  const n=p?.periodDescriptor?.number,type=p?.periodDescriptor?.periodType;
  if(!Number.isSafeInteger(n)||n<=lastPeriod||!['REG','OT'].includes(type)||!Array.isArray(p.goals))return null;
  lastPeriod=n;
  for(const g of p.goals){
   const team=typeof g.teamAbbrev==='string'?g.teamAbbrev:g.teamAbbrev?.default;
   if(team===d.awayTeam.abbrev)away++;else if(team===d.homeTeam.abbrev)home++;else return null;
   if(g.awayScore!==away||g.homeScore!==home)return null;
   if(team===d[win].abbrev&&(win==='awayTeam'?away:home)===threshold)candidate=g;
  }
 }
 return away===a&&home===b?candidate:null;
}
function nativeGoalBadges(g,shootout,winner){
 if(shootout)return [{label:'NÁJEZD',title:'Proměněný nájezd'}];
 const tags=[],strength=String(g.strength||'').toLowerCase(),modifier=String(g.goalModifier||'').toLowerCase();
 if(['pp','powerplay','power-play'].includes(strength))tags.push({label:'PP',title:'Gól v přesilovce'});
 if(['sh','shorthanded','short-handed'].includes(strength))tags.push({label:'SH',title:'Gól v oslabení'});
 if(['empty-net','awarded-empty-net'].includes(modifier)||g.emptyNet===true||g.emptyNet===1)tags.push({label:'EN',title:'Gól do prázdné branky'});
 if(winner)tags.push({label:'VÍTĚZNÝ GÓL',title:'Určeno z úplného oficiálního průběhu skóre'});
 return tags;
}
function nativeGoalNameAttr(id,team){
 return Number.isSafeInteger(id)&&id>0&&Number.isSafeInteger(team)?' data-goal-player="'+id+'" data-goal-team-id="'+team+'"':'';
}
function nativeGoalPersonName(p){
 const nameOf=v=>typeof v==='string'?v.trim():typeof v?.default==='string'?v.default.trim():'';
 return nameOf(p?.name)||[nameOf(p?.firstName),nameOf(p?.lastName)].filter(Boolean).join(' ');
}
async function enrichNativeGoalNames(game){
 if(!document.body.classList.contains('fan-native'))return;
 const root=$('matchGoalEvents'),id=String(game.id),request=bangerDetailRequestId;
 if(!root)return;
 const nodes=[...root.querySelectorAll('[data-goal-player]')];
 if(!nodes.some(el=>/^\p{L}\.\s/u.test(el.textContent)))return;
 try{
  const play=await bangerGetPlayByPlay(id);
  if(request!==bangerDetailRequestId||String(play?.id)!==id||!bangerIsCurrentDetail(id,'matchGoalEvents',root))return;
  const roster=Array.isArray(play.rosterSpots)?play.rosterSpots:[];
  const nameOf=v=>typeof v==='string'?v.trim():typeof v?.default==='string'?v.default.trim():'';
  for(const el of nodes){
   if(!root.contains(el)||!/^\p{L}\.\s/u.test(el.textContent))continue;
   const player=Number(el.dataset.goalPlayer),team=Number(el.dataset.goalTeamId);
   if(![game.awayTeam?.id,game.homeTeam?.id].includes(team))continue;
   const matches=roster.filter(p=>p.playerId===player&&p.teamId===team);
   if(matches.length!==1)continue;
   const first=nameOf(matches[0].firstName),last=nameOf(matches[0].lastName);
   if(first.length>=2&&last)el.textContent=first+' '+last;
  }
 }catch{/* Preserve the source name on failure. */}
}
function nativeGoalCard(g,d,scorer,assists,videoLink,team,shootout=false,winner=false){
 const validTeam=['awayTeam','homeTeam'].some(k=>d[k]?.abbrev===team)&&/^[A-Z]{3}$/.test(team);
 const color=validTeam?dashClubColor(team):'#477f9b';
 const teamId=[d.awayTeam,d.homeTeam].find(t=>t?.abbrev===team)?.id;
 const badges=nativeGoalBadges(g,shootout,winner).map(x=>'<span class="native-goal-tag" title="'+safe(x.title)+'">'+safe(x.label)+'</span>').join('');
 const assistHtml=(Array.isArray(g.assists)?g.assists:[]).map(p=>{const name=nativeGoalPersonName(p);return name?'<span'+nativeGoalNameAttr(p.playerId,teamId)+'>'+safe(name)+'</span>':''}).filter(Boolean).join(', ');
 const a=g.awayScore,b=g.homeScore,hasScore=Number.isSafeInteger(a)&&a>=0&&Number.isSafeInteger(b)&&b>=0;
 return '<article class="event goal-event native-goal-card'+(winner?' native-goal-winner':'')+'" style="--goal-club:'+safe(color)+'"><div class="native-goal-meta"><span>'+safe(g.timeInPeriod||'—')+'</span><div class="native-goal-tags">'+badges+'<span class="native-goal-team">'+safe(team||'NHL')+'</span></div></div><div class="native-goal-main"><div class="native-goal-face"><span aria-hidden="true">●</span>'+nativeGoalPortrait(g,d,team)+'</div><div class="native-goal-person"><b'+nativeGoalNameAttr(g.playerId,teamId)+'>'+safe(scorer)+'</b><small>Asistence: '+(assistHtml||safe(assists.join(', ')||'bez asistence'))+'</small></div><strong class="native-goal-score" aria-label="Skóre po gólu">'+(hasScore?safe(a+' : '+b):'—')+'</strong></div>'+videoLink+'</article>';
}
function bindNativeGoalPortraits(){
 if(!document.body.classList.contains('fan-native'))return;
 const root=$('matchGoalEvents');
 if(!root)return;
 for(const img of root.querySelectorAll('img[data-goal-portrait]')){
  if(img.dataset.goalBound)continue;
  img.dataset.goalBound='true';
  const fallback=()=>{img.hidden=true};
  img.addEventListener('error',fallback,{once:true});
  if(img.complete&&!img.naturalWidth)fallback();
 }
}
function matchGoalSummary(id,d){
const native=document.body.classList.contains('fan-native');const winner=native?nativeGoalWinner(d):null;const periods=d.summary?.scoring||[];const personName=n=>{if(typeof n==='string')return n;if(!n||typeof n!=='object')return '';return n.default||[n.firstName?.default||n.firstName,n.lastName?.default||n.lastName].filter(x=>typeof x==='string').join(' ')||''};const periodLabel=p=>p.periodDescriptor?.periodType==='OT'?'Prodloužení':p.periodDescriptor?.periodType==='SO'?'Nájezdy':(p.periodDescriptor?.number||1)+'. třetina';const gameRecapLinks=window.BangerGameRecaps?.collect(d)||[];const gameRecapsHtml=gameRecapLinks.length?'<section class="game-recap-links" aria-label="Sestřih zápasu"><h3>🎬 Sestřih zápasu</h3>'+gameRecapLinks.map(v=>'<a href="'+safe(v.url)+'" target="_blank" rel="noopener noreferrer">'+safe(v.label)+' na NHL.com</a>').join(native?'':' · ')+'</section>':'';const videoClips=window.BangerLiveHighlights?.collect(id,d)||[];const videoPeriods=window.BangerGoalVideoMap?.mapGoals(id,d,videoClips)||[];const events=periods.length?periods.map((p,i)=>{const goals=p.goals||[];const title=p.periodDescriptor?.periodType==='OT'?'Prodloužení':p.periodDescriptor?.periodType==='SO'?'Nájezdy':(p.periodDescriptor?.number||i+1)+'. třetina';return '<section class="periodgoals"><h4 class="periodtitle">'+safe(title)+' <span>'+safe(native?nativeGoalCount(goals.length):goals.length+' gólů')+'</span></h4>'+(goals.length?goals.map(g=>{const scorer=personName(g.name)||[personName(g.firstName),personName(g.lastName)].filter(Boolean).join(' ')||'Střelec';const assists=(g.assists||[]).map(x=>personName(x.name)||[personName(x.firstName),personName(x.lastName)].filter(Boolean).join(' ')).filter(Boolean);const eventIndex=(p.goals||[]).indexOf(g);const clip=videoPeriods[i]?.goals?.[eventIndex]?.video;const officialVideo=clip&&window.BangerLiveHighlights?.safeUrl(clip.officialUrl);const videoId=g.eventId??g.eventID;const videoLink=Number.isSafeInteger(Number(videoId))?'<div class="goal-video-link" data-video-event="'+safe(videoId)+'">'+(officialVideo?'<a href="'+safe(officialVideo)+'" target="_blank" rel="noopener noreferrer" aria-label="Přehrát oficiální video gólu na NHL.com">▶ Přehrát gól na NHL.com</a>':'')+'</div>':'';if(native)return nativeGoalCard(g,d,scorer,assists,videoLink,personName(g.teamAbbrev)||'',p.periodDescriptor?.periodType==='SO',winner===g);return '<div class="event goal-event"><span class="event-marker" aria-hidden="true">●</span><small>'+safe(g.timeInPeriod||'—')+' · '+safe(personName(g.teamAbbrev)||g.teamAbbrev||'')+'</small><div>🥅 <b>'+safe(scorer)+'</b> '+safe(g.awayScore??'')+' : '+safe(g.homeScore??'')+'</div><small>Asistence: '+safe(assists.join(', ')||'bez asistence')+'</small>'+videoLink+'</div>'}).join(''):'<p class="nogols">Bez gólu</p>')+'</section>'}).join(''):'<p>Zatím nejsou dostupné záznamy gólů.</p>';
 return {events,gameRecapsHtml,gameRecapLinks};
}
// GAME CENTER 04: only official NHL star selections, never inferred rankings.
let starRetryTimer=null,starRetryCount=0,starRequestPending=false;
function resetOfficialStars(){
 if(starRetryTimer!==null)clearTimeout(starRetryTimer);
 starRetryTimer=null;starRetryCount=0;starRequestPending=false;
}
function officialStars(game){
 if(!['FINAL','OFF'].includes(game?.gameState)||!Array.isArray(game.summary?.threeStars))return [];
 const teams=[game.awayTeam?.abbrev,game.homeTeam?.abbrev].filter(Boolean);
 const nameOf=v=>typeof v==='string'?v.trim():typeof v?.default==='string'?v.default.trim():'';
 const rows=game.summary.threeStars.map(p=>{
  const name=nameOf(p?.name)||[nameOf(p?.firstName),nameOf(p?.lastName)].filter(Boolean).join(' ');
  const rank=p?.star,id=p?.playerId,team=nameOf(p?.teamAbbrev);
  if(![1,2,3].includes(rank)||!Number.isSafeInteger(id)||id<=0||!teams.includes(team)||!name)return null;
  const photo=typeof p.headshot==='string'&&/^https:\/\/assets\.nhle\.com\/mugs\/nhl\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.png$/.test(p.headshot)?p.headshot:'';
  const stats=[];
  if(p.position==='G'){
   if(Number.isFinite(p.savePctg)&&p.savePctg>=0&&p.savePctg<=100)stats.push('Úspěšnost '+(p.savePctg<=1?p.savePctg*100:p.savePctg).toFixed(1)+' %');
  }else{
   if(Number.isInteger(p.goals)&&p.goals>=0)stats.push('G '+p.goals);
   if(Number.isInteger(p.assists)&&p.assists>=0)stats.push('A '+p.assists);
   if(Number.isInteger(p.points)&&p.points>=0)stats.push('B '+p.points);
  }
  return {rank,id,team,name,photo,stats};
 }).filter(Boolean);
 if(new Set(rows.map(p=>p.rank)).size!==rows.length||new Set(rows.map(p=>p.id)).size!==rows.length)return [];
 return rows.sort((a,b)=>a.rank-b.rank);
}
// Enrich abbreviated official names only from the same game's roster and team.
async function enrichOfficialStarNames(game,section,rows){
 const abbreviated=rows.filter(p=>/^\p{L}\.\s/u.test(p.name));
 if(!abbreviated.length)return;
 const request=bangerDetailRequestId,id=String(game.id);
 try{
  const play=await bangerGetPlayByPlay(id);
  if(request!==bangerDetailRequestId||String(play?.id)!==id||!bangerIsCurrentDetail(id,'matchOfficialStars',section))return;
  for(const p of abbreviated){
   const team=[game.awayTeam,game.homeTeam].find(t=>t?.abbrev===p.team);
   if(!Number.isSafeInteger(team?.id))continue;
   const matches=(Array.isArray(play.rosterSpots)?play.rosterSpots:[]).filter(r=>r.playerId===p.id&&r.teamId===team.id);
   if(matches.length!==1)continue;
   const nameOf=v=>typeof v==='string'?v.trim():typeof v?.default==='string'?v.default.trim():'';
   const first=nameOf(matches[0].firstName),last=nameOf(matches[0].lastName);
   if(!first||!last||first.length<2)continue;
   const node=section.querySelector('[data-star-player="'+p.id+'"] strong');
   if(node&&node.textContent===p.name)node.textContent=first+' '+last;
  }
 }catch{/* Keep the official abbreviated name on enrichment failure. */}
}
function showOfficialStars(game,finished=false){
 if(!document.body.classList.contains('fan-native')||(!finished&&!['FINAL','OFF'].includes(game?.gameState))||String(game?.id)!==String(bangerActiveDetailGameId)||$('liveArena').classList.contains('hidden'))return;
 const root=$('arenaBody'),score=root.querySelector('.match-broadcast-score');
 if(!score)return;
 let section=$('matchOfficialStars');
 if(!section){section=document.createElement('section');section.id='matchOfficialStars';section.className='official-stars';section.setAttribute('aria-label','Oficiální hvězdy utkání');score.after(section)}
 const rows=officialStars(game);
 if(rows.length===3){
  if(starRetryTimer!==null)clearTimeout(starRetryTimer);
  starRetryTimer=null;
  section.dataset.complete='true';
  section.innerHTML='<header><h3>Tři hvězdy utkání</h3><small>OFICIÁLNÍ VÝBĚR NHL</small></header><div class="official-stars-grid">'+rows.map(p=>'<article class="official-star" data-star-rank="'+p.rank+'" data-star-player="'+p.id+'"><span class="official-star-rank">'+p.rank+'. ★</span><div class="official-star-photo">'+(p.photo?'<img src="'+safe(p.photo)+'" loading="lazy" decoding="async" alt="">':'<span aria-hidden="true">★</span>')+'</div><strong>'+safe(p.name)+'</strong><span class="official-star-team">'+safe(p.team)+'</span>'+(p.stats.length?'<small>'+safe(p.stats.join(' · '))+'</small>':'')+'</article>').join('')+'</div>';
  for(const img of section.querySelectorAll('img'))img.addEventListener('error',()=>{img.hidden=true},{once:true});
  void enrichOfficialStarNames(game,section,rows);
  return;
 }
 if(section.dataset.complete==='true')return;
 section.innerHTML='<header><h3>Tři hvězdy utkání</h3><small>OFICIÁLNÍ VÝBĚR NHL</small></header><p>Oficiální výběr NHL zatím není dostupný.</p>';
 // The shared final landing cache lasts 120s. Retry at most twice after expiry.
 if(starRetryTimer!==null||starRequestPending||starRetryCount>=2)return;
 const requestId=bangerDetailRequestId,id=String(game.id);
 starRetryTimer=setTimeout(async()=>{
  starRetryTimer=null;
  if(requestId!==bangerDetailRequestId||!bangerIsCurrentDetail(id,'matchOfficialStars',section))return;
  starRetryCount++;starRequestPending=true;
  let next=null;
  try{next=await get('https://api-web.nhle.com/v1/gamecenter/'+id+'/landing')}catch{}
  if(requestId!==bangerDetailRequestId||!bangerIsCurrentDetail(id,'matchOfficialStars',section))return;
  starRequestPending=false;
  showOfficialStars(String(next?.id)===id?next:game,true);
 },125000);
}
function matchPeriodScores(d,away=d.awayTeam||{},home=d.homeTeam||{}){const lines=(d.summary?.scoring||[]).map((p,i)=>{const kind=p.periodDescriptor?.periodType;const number=p.periodDescriptor?.number||i+1;const title=kind==='OT'?'PROD.':kind==='SO'?'NÁJEZDY':number+'. TŘ.';const gs=p.goals||[];const count=ab=>gs.filter(g=>{const t=g.teamAbbrev;return (typeof t==='string'?t:t?.default)===ab}).length;return {title,away:count(away.abbrev),home:count(home.abbrev),kind}});if(!lines.length)return '<p class="periodnote">Výsledky třetin zatím nejsou dostupné.</p>';const cells=(label,values)=>'<div class="periodscoreline"><b>'+safe(label)+'</b>'+values.map(v=>'<span>'+safe(v)+'</span>').join('')+'</div>';return '<div class="periodscore" style="--periods:'+lines.length+'"><div class="periodscoregrid">'+cells('TŘETINY',lines.map(x=>x.title)).replace('class="periodscoreline"','class="periodscoreline periodscorehead"')+cells(away.abbrev||'HOSTÉ',lines.map(x=>x.away))+cells(home.abbrev||'DOMÁCÍ',lines.map(x=>x.home))+'</div></div>'}
/* Native presentation only: retain the original tabs and game-state rules. */
function styleNativeGameCenter(gameState){
 if(!document.body.classList.contains('fan-native'))return;
 const root=$('arenaBody'),nav=root.querySelector('.match-tabs'),goals=root.querySelector('.ux-goal-center');
 if(!nav||!goals)return;
 const phase=['FUT','PRE'].includes(gameState)?'pregame':['FINAL','OFF'].includes(gameState)?'final':'live';
 if(root.dataset.gamePhase===phase)return;
 root.dataset.gamePhase=phase;
 const hero=root.querySelector('.match-broadcast-score');
 if(hero){
  root.style.setProperty('--game-away-color',hero.style.getPropertyValue('--match-away'));
  root.style.setProperty('--game-home-color',hero.style.getPropertyValue('--match-home'));
 }
 const order=phase==='pregame'?['overview','lineups','actual-lineups','timeline','goals']:phase==='final'?['overview','goals','timeline','actual-lineups','lineups']:['overview','timeline','goals','actual-lineups','lineups'];
 const more=nav.querySelector('.match-more-wrap');
 for(const key of order){const tab=nav.querySelector('[data-match-tab="'+key+'"]');if(tab)nav.insertBefore(tab,more)}
 // Pregame actions belong above the unavailable video links. Move the existing
 // nodes rather than duplicating controls; restore their live/final priority.
 if(phase==='pregame')root.insertBefore(goals,root.querySelector('.match-footnote'));
 else root.insertBefore(goals,nav);
 const icons={
  overview:['M4 20V12h4v8z M10 20V7h4v13z M16 20V3h4v17z','Přehled'],
  timeline:['M3 12h4l3-7 4 14 3-7h4','Události'],
  goals:['M3 19V6h18v13 M3 9h18 M7 9v10 M12 9v10 M17 9v10 M3 14h18','Góly'],
  'actual-lineups':['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 4a4 4 0 0 1 0 7 M22 21v-2a4 4 0 0 0-4-4','Sestavy'],
  lineups:['M3 4h18v16H3z M12 4v16 M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0','Projekce'],
  commentary:['M4 4h16v13H9l-5 4z M8 8h8 M8 12h6','Komentář'],
  players:['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M4 21v-2a8 8 0 0 1 16 0v2','Hráči'],
  penalties:['M12 8v5l3 2 M12 22a9 9 0 1 0 0-18 9 9 0 0 0 0 18 M9 2h6','Tresty'],
  more:['M4 6h16 M4 12h16 M4 18h16','Více']
 };
 for(const button of nav.querySelectorAll('.match-tab')){
  if(button.dataset.premiumIcon)continue;
  const entry=icons[button.dataset.matchTab||'more'];if(!entry)continue;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.8');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');
  const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',entry[0]);svg.appendChild(path);
  const label=document.createElement('span');label.textContent=entry[1];
  button.replaceChildren(svg,label);button.dataset.premiumIcon='true';
 }
 // A visible final-game shortcut uses the existing player/statistics tab.
 const existing=root.querySelector('#premiumFinalPlayers');
 if(phase==='final'&&!existing){
  const button=document.createElement('button');button.type='button';button.id='premiumFinalPlayers';button.className='btn';button.textContent='Hráči a statistiky ›';
  button.onclick=()=>{nav.querySelector('[data-match-tab="players"]')?.click();nav.scrollIntoView({block:'start'})};
  goals.after(button);
 }else if(phase!=='final')existing?.remove();
}
async function detail(id,b){if(bangerVideoRefresh){bangerVideoRefresh.stop();bangerVideoRefresh=null;}resetOfficialStars();document.dispatchEvent(new Event('banger:commentary-stop'));bangerDetailNavigation.open();++czToken;if(czTimer){clearInterval(czTimer);czTimer=null;}const detailRequestId=++bangerDetailRequestId;bangerActiveDetailGameId=String(id);/* Keep the original match-card label intact while the modal loads. */$('liveArena').classList.remove('hidden');document.body.classList.add('ux-arena-open');$('arenaBody').innerHTML='<button class="btn close" id="closeArena">✕ Zavřít</button><h2>Načítám detail NHL…</h2>';$('closeArena').onclick=closeArena;document.body.style.overflow='hidden';$('arenaBody').scrollTop=0;delete $('arenaBody').dataset.gamePhase;try{const d=await get('https://api-web.nhle.com/v1/gamecenter/'+id+'/landing');if(detailRequestId!==bangerDetailRequestId||$('liveArena').classList.contains('hidden'))return;if(String(d?.id)!==String(id))throw Error('Zdroj vrátil jiný zápas.');const away=d.awayTeam||{},home=d.homeTeam||{};const ab=t=>t.abbrev||t.commonName?.default||t.name?.default||'NHL';const img=t=>{
 const code=t?.abbrev;
 if(!document.body.classList.contains('fan-native')||typeof code!=='string'||!/^[A-Z]{3}$/.test(code))return t.logo?'<img src="'+safe(t.logo)+'" alt="">':'';
 const primary='https://assets.nhle.com/logos/nhl/svg/'+code+'_dark.svg';
 const fallback='https://assets.nhle.com/logos/nhl/svg/'+code+'_light.svg';
 return '<img src="'+safe(primary)+'" data-match-crest-fallback="'+safe(fallback)+'" alt="">';
};const {events,gameRecapsHtml,gameRecapLinks}=matchGoalSummary(id,d);const periodScores=matchPeriodScores(d,away,home);const shotsAway=away.sog??away.shotsOnGoal,shotsHome=home.sog??home.shotsOnGoal;const stat=(label,x,y)=>x==null&&y==null?'':'<div class="arenastat"><b>'+safe(x??'—')+'</b><span>'+label+'</span><b>'+safe(y??'—')+'</b></div>';const pd=d.periodDescriptor||{};const clock=d.clock?.timeRemaining;const status=state(d.gameState);
const uxLive=['LIVE','CRIT'].includes(d.gameState),uxFinal=['FINAL','OFF'].includes(d.gameState);
const uxStart=Number.isFinite(Date.parse(d.startTimeUTC||''))?new Date(d.startTimeUTC).toLocaleString('cs-CZ',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Prague'}):'Čas nezjištěn';
const uxShots=shotsAway!=null&&shotsHome!=null?safe(shotsAway)+' : '+safe(shotsHome):'Zatím bez údajů';
const uxMatchSummary='<div class="ux-match-summary" aria-label="Rychlý přehled zápasu">'+
'<div class="ux-match-fact"><small>ZAČÁTEK · ČR</small><strong>'+safe(uxStart)+'</strong><span>Čas Praha</span></div>'+
'<div class="ux-match-fact"><small>'+(uxLive||uxFinal?'STŘELY NA BRANKU':'PŘED ZÁPASEM')+'</small><strong>'+(uxLive||uxFinal?uxShots:'Čeká se na úvodní vhazování')+'</strong><span>'+(uxLive||uxFinal?safe(ab(away))+' : '+safe(ab(home)):'Projekce sestav nejsou potvrzené')+'</span></div></div>';
const uxPreview=['FUT','PRE'].includes(d.gameState)?'<section class="match-pregame-center"><h3>Předzápasový přehled</h3><div id="matchPregameGoalies" class="match-pregame-goalies" aria-live="polite"><p>Načítám dostupné informace o brankářích…</p></div><button type="button" class="btn" id="matchPregameProjection">Zobrazit projekce sestav ›</button><small>Projekce nejsou potvrzené soupisky.</small></section>':'';
$('arenaBody').innerHTML='<div class="arenatop"><div class="tag">BANGER NHL · LIVE GAME CENTER</div><button class="btn close" id="closeArena">✕ Zavřít</button></div><div class="arena-status"><span class="arena-state '+(uxLive?'arena-state-live':'')+'">'+safe(uxFinal?(pd.periodType==='OT'?'KONEC PO PRODLOUŽENÍ':pd.periodType==='SO'?'KONEC PO NÁJEZDECH':'KONEC'):status)+'</span>'+(uxFinal?'':('<span class="arena-period">'+(pd.periodType==='OT'?'Prodloužení':pd.periodType==='SO'?'Nájezdy':pd.number?safe(pd.number)+'. třetina':'')+'</span>'))+(!uxFinal?'<span class="arena-clock"'+(!clock&&!d.clock?.inIntermission?' hidden':'')+'>'+(d.clock?.inIntermission?'Přestávka':clock?'⏱ '+safe(clock):'')+'</span>':'')+'</div><div class="arenascore match-broadcast-score" style="--match-away:'+safe(dashClubColor(away.abbrev))+';--match-home:'+safe(dashClubColor(home.abbrev))+'"><div class="arenateam">'+img(away)+safe(ab(away))+'</div><div class="arenanum">'+(['FUT','PRE'].includes(d.gameState)?(Number.isFinite(Date.parse(d.startTimeUTC||''))?safe(new Date(d.startTimeUTC).toLocaleTimeString('cs-CZ',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Prague'})):'VS'):safe(away.score??'–')+' : '+safe(home.score??'–'))+'</div><div class="arenateam">'+img(home)+safe(ab(home))+'</div></div>'+uxMatchSummary+'<div class="ux-goal-center" aria-label="Góly a sestřihy"><button type="button" class="ux-goal-center-action" id="goalCenterOpenGoals">🥅 <strong>Všechny góly</strong><small>Střelci, asistence a videa</small></button><div class="ux-goal-center-recaps" id="goalCenterRecaps">'+(gameRecapLinks.length?gameRecapLinks.map(v=>'<a href="'+safe(v.url)+'" target="_blank" rel="noopener noreferrer">🎬 '+safe(v.label)+' na NHL.com</a>').join(''):'<span class="ux-goal-center-unavailable">🎬 Sestřih zatím není dostupný</span>')+'</div></div><nav class="match-tabs" role="tablist" aria-label="Sekce zápasu"><button type="button" class="match-tab active" data-match-tab="overview" role="tab" aria-selected="true">📊 Přehled</button><button type="button" class="match-tab" data-match-tab="timeline" role="tab" aria-selected="false">⚡ Události</button><button type="button" class="match-tab" data-match-tab="goals" role="tab" aria-selected="false">🥅 Góly</button><button type="button" class="match-tab" data-match-tab="actual-lineups" role="tab" aria-selected="false">🏒 Sestavy</button><button type="button" class="match-tab" data-match-tab="lineups" role="tab" aria-selected="false">🧩 Projekce</button><div class="match-more-wrap"><button type="button" class="match-tab match-more-toggle" id="matchMoreToggle" aria-expanded="false" aria-controls="matchMoreMenu">☰ Více</button><div class="match-more-menu hidden" id="matchMoreMenu"><button type="button" class="match-tab" data-match-tab="commentary" role="tab" aria-selected="false">📝 Komentář</button><button type="button" class="match-tab" data-match-tab="players" role="tab" aria-selected="false">🏒 Hráči</button><button type="button" class="match-tab" data-match-tab="penalties" role="tab" aria-selected="false">⏱ Tresty</button></div></div></nav><section class="match-pane" data-match-pane="overview">'+uxPreview+(uxLive||uxFinal?'<div id="matchPeriodScores"><h3 class="periodscoretitle">Výsledky třetin</h3>'+periodScores+'</div>':'')+(uxFinal?'<section id="actualGameGoalies" data-final-boxscore="true" aria-live="polite"></section>':'')+'<h3 id="matchTeamStatsTitle">📊 Statistiky zápasu</h3><div id="matchTeamStats" class="stats-panel" data-available="false"><div class="statcompare-teams"><span>'+safe(ab(away))+'</span><span>POROVNÁNÍ TÝMŮ</span><span>'+safe(ab(home))+'</span></div><div class="arenastat"><b>'+safe(shotsAway??'—')+'</b><span>Střely na branku</span><b>'+safe(shotsHome??'—')+'</b></div><p style="color:#8ba9c5">Načítám další týmové statistiky…</p></div></section><section class="match-pane hidden" data-match-pane="timeline"><div id="bangerGameTimeline">Načítám události NHL…</div></section><section class="match-pane hidden" data-match-pane="commentary"><div class="banger-commentary-head"><span class="banger-update-hint">● Živá data · aktualizace po 8 s</span><button type="button" class="btn" id="commentaryRefresh" title="Aktualizovat komentář" aria-label="Aktualizovat komentář">↻</button></div><div id="commentaryFeed">Načítám…</div></section><section class="match-pane hidden" data-match-pane="goals"><h3>🥅 Góly a asistence</h3><div id="matchGoalEvents">'+events+'</div>'+gameRecapsHtml+'</section><section class="match-pane hidden" data-match-pane="actual-lineups"><h3>🏒 Sestavy podle zápisu NHL</h3><div class="actual-lineup-tabs" role="group" aria-label="Typ sestavy"><button type="button" class="actual-lineup-tab" disabled data-lineup-mode="even" aria-pressed="true">5 na 5</button><button type="button" class="actual-lineup-tab" disabled data-lineup-mode="pp" aria-pressed="false">Přesilovky (PP)</button><button type="button" class="actual-lineup-tab" disabled data-lineup-mode="pk" aria-pressed="false">Oslabení (PK)</button></div><div id="actualLineups">Načítám soupisky ze zápisu NHL…</div></section><section class="match-pane hidden" data-match-pane="lineups"><h3>🧩 Projekční sestavy</h3><div id="lineupProjection">Načítám informace…</div></section><section class="match-pane hidden" data-match-pane="players"><h3>🏒 Statistiky hráčů a brankářů</h3><div id="boxscoreContent">Načítám sestavy a statistiky…</div></section><section class="match-pane hidden" data-match-pane="penalties"><h3>⏱ Vyloučení</h3><div id="matchPenalties">Načítám vyloučení…</div></section><p class="match-footnote">'+(d.publishedSnapshot?'Publikovaný snímek NHL · některé aktuální údaje mohou chybět.':'Data z NHL · za hry se dostupné údaje průběžně aktualizují.')+' Projekce sestav nejsou potvrzenými soupiskami.</p>';$('closeArena').onclick=closeArena;
 for(const crest of $('arenaBody').querySelectorAll('img[data-match-crest-fallback]')){
  const recover=()=>{
   if(crest.dataset.matchCrestFallback){
    const fallback=crest.dataset.matchCrestFallback;
    delete crest.dataset.matchCrestFallback;
    crest.classList.add('match-crest-fallback');
    crest.src=fallback;
   }else{crest.hidden=true}
  };
  crest.addEventListener('error',recover);
  if(crest.complete&&!crest.naturalWidth)recover();
 }
 bindNativeGoalPortraits();void enrichNativeGoalNames(d);initMatchTabs();$('arenaBody').style.setProperty('--overview-away',dashClubColor(away.abbrev));$('arenaBody').style.setProperty('--overview-home',dashClubColor(home.abbrev));styleNativeGameCenter(d.gameState);showOfficialStars(d);const pregameButton=$('matchPregameProjection');if(pregameButton)pregameButton.onclick=()=>{$('arenaBody').querySelector('[data-match-tab="lineups"]')?.click()};const goalCenterButton=$('goalCenterOpenGoals');if(goalCenterButton)goalCenterButton.onclick=()=>{$('arenaBody').querySelector('[data-match-tab="goals"]')?.click();$('arenaBody').querySelector('.match-tabs')?.scrollIntoView({block:'start',behavior:'smooth'})};
// VIDEO-25: score endpoint supplies recap links on games where landing omits them.
if(!gameRecapLinks.length&&window.BangerGameRecaps&&/^\d{4}-\d{2}-\d{2}$/.test(String(d.gameDate||''))){
 const recapRequestId=detailRequestId;
 get('https://api-web.nhle.com/v1/score/'+d.gameDate).then(score=>{
  if(recapRequestId!==bangerDetailRequestId||$('liveArena').classList.contains('hidden'))return;
  const game=(score?.games||[]).find(g=>String(g.id)===String(id));
  const links=window.BangerGameRecaps.collect(game);
  if(!links.length)return;
  const pane=$('arenaBody').querySelector('[data-match-pane="goals"]');
  if(!pane||pane.querySelector('.game-recap-links'))return;
  const section=document.createElement('section');section.className='game-recap-links';section.setAttribute('aria-label','Sestřih zápasu');
  const title=document.createElement('h3');title.textContent='🎬 Sestřih zápasu';section.appendChild(title);
  for(const clip of links){const a=document.createElement('a');a.href=clip.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent=clip.label+' na NHL.com';section.appendChild(a);section.appendChild(document.createTextNode(' '))}
  pane.appendChild(section);
  const heroRecaps=$('goalCenterRecaps');
  if(heroRecaps){heroRecaps.replaceChildren();for(const clip of links){const a=document.createElement('a');a.href=clip.url;a.target='_blank';a.rel='noopener noreferrer';a.textContent='🎬 '+clip.label+' na NHL.com';heroRecaps.appendChild(a)}}
 }).catch(()=>{/* Recap links are optional; never disrupt match detail. */});
}
if(!b.classList.contains('dash-game')) b.textContent='DETAIL ZÁPASU ↗';
if(window.BangerVideoRefresh&&window.BangerLiveHighlights&&!uxFinal){
 const expectedRequest=detailRequestId;
 const current=()=>expectedRequest===bangerDetailRequestId&&bangerIsCurrentDetail(id,'arenaBody',$('arenaBody'));
 const goalSignature=g=>JSON.stringify([g.gameState,g.periodDescriptor?.periodType,g.awayTeam?.score,g.homeTeam?.score,g.summary?.scoring||[]]);
 let scoring=goalSignature(d);
 let recapShown=gameRecapLinks.length>0;
 bangerVideoRefresh=window.BangerVideoRefresh.create({
  fetchLanding:()=>get('https://api-web.nhle.com/v1/gamecenter/'+id+'/landing'),
  isCurrent:current,
  isVisible:()=>!document.hidden,
  apply:landing=>{
   if(String(landing?.id)!==String(id)||!['LIVE','CRIT','FINAL','OFF'].includes(landing.gameState))return;
   const root=$('arenaBody');
   const nextScoring=goalSignature(landing);
   const newGoals=Array.isArray(landing.summary?.scoring)&&nextScoring!==scoring;
   const {events,gameRecapsHtml,gameRecapLinks}=matchGoalSummary(id,landing);
   if(newGoals){
    $('matchGoalEvents').innerHTML=events;
    bindNativeGoalPortraits();
    void enrichNativeGoalNames(landing);
    scoring=nextScoring;
    const scores=$('matchPeriodScores');
    if(scores)scores.innerHTML='<h3 class="periodscoretitle">Výsledky třetin</h3>'+matchPeriodScores(landing);
   }
   if(!recapShown&&gameRecapLinks.length&&!root.querySelector('.game-recap-links')){
    $('matchGoalEvents').insertAdjacentHTML('afterend',gameRecapsHtml);
    $('goalCenterRecaps').replaceChildren(...Array.from(root.querySelectorAll('.game-recap-links a'),link=>link.cloneNode(true)));
    recapShown=true;
   }
   loadBoxscore(id,landing,true);
   const goalies=$('actualGameGoalies');
   if(goalies)showActualGameGoalies(landing,goalies);
   if(['FINAL','OFF'].includes(landing.gameState)){showOfficialStars(landing);bangerVideoRefresh?.stop();}
  }
 });
 bangerVideoRefresh.start();
}
loadBoxscore(id,d);loadLineupProjection(d);loadFanGoaliePanel(d,$("matchPregameGoalies"));startCzechCommentary(id,d);loadGameTimeline(id)}catch(e){if(detailRequestId!==bangerDetailRequestId||$('liveArena').classList.contains('hidden'))return;$('arenaBody').innerHTML='<button class="btn close" id="closeArena">✕ Zavřít</button><h2>Detail není dostupný</h2><p>'+safe(e.message)+'</p>';$('closeArena').onclick=closeArena;if(b.classList.contains('dash-game')){b.querySelector('.dash-game-state')?.replaceChildren(document.createTextNode('Zkusit znovu'))}else b.textContent='Zkusit znovu'}}
function mergeLineupGoalieCards(){
 const actual=document.getElementById('actualGameGoalies'),projection=document.getElementById('lineupProjection');
 if(!actual||!projection)return;
 const realCards=Array.from(actual.querySelectorAll('.lineup-team-item[data-team]'));
 const projectedCards=Array.from(projection.querySelectorAll('.lineup-team-item[data-team]')).filter(p=>!p.closest('details'));
 if(actual.dataset.finalBoxscore==='true'){projectedCards.forEach(card=>{card.style.display='none'});return}
 for(const card of realCards){
  const projected=projectedCards.find(p=>p.dataset.team===card.dataset.team);
  if(!projected)continue;
  const hasStats=!!card.querySelector('strong');
  if(!hasStats){card.style.display='none';projected.style.display='';continue}
  card.style.display='';
  const confirmed=projected.textContent.includes('Potvrzený start');
  const projectedOnly=projected.textContent.includes('Předpokládaný start');
  let label=card.querySelector('.merged-goalie-status');
  if(!label){label=document.createElement('div');label.className='merged-goalie-status';label.style.cssText='font-size:12px;margin-top:7px;color:#75edb3';card.appendChild(label)}
  label.textContent=confirmed?'Potvrzený start · ověřeno před zápasem':projectedOnly?'Předpokládaný start před zápasem · skutečný start doložen zápisem NHL':'Nastoupil do zápasu · oficiální zápis NHL';
  const source=projected.querySelector('a[href]');
  if(source){const link=source.cloneNode(true);link.textContent=' · Zdroj ověření';link.style.marginLeft='5px';label.appendChild(link)}
  projected.style.display='none';
 }
}
// Completed-game presentation only; never used as a model input.
function finalBoxscoreGoalies(game,box,key){
 const id=game?.id||game?.gameId;
 if(!id||String(box?.id)!==String(id)||!['FINAL','OFF'].includes(box?.gameState)||!game[key]?.abbrev||box[key]?.abbrev!==game[key].abbrev)return [];
 const rows=box.playerByGameStats?.[key]?.goalies;
 if(!Array.isArray(rows))return [];
 const valid=rows.filter(p=>p&&Number.isSafeInteger(p.playerId)&&p.playerId>0&&p.position==='G');
 const unique=valid.filter(p=>valid.filter(q=>q.playerId===p.playerId).length===1);
 const played=unique.filter(p=>p.starter===true||typeof p.toi==='string'&&/^\d+:[0-5]\d$/.test(p.toi)&&/[1-9]/.test(p.toi)||Number(p.shotsAgainst)>0||Number(p.saves)>0);
 return played.sort((a,b)=>Number(b.starter===true)-Number(a.starter===true));
}
function finalGoalieSavePercentage(p){
 const raw=p.savePctg??p.savePercentage;
 if(raw===null||raw===undefined||raw===''||p.shotsAgainst===0)return '—';
 const v=Number(raw);
 return Number.isFinite(v)&&v>=0&&v<=100?(v<=1?v*100:v).toFixed(1)+' %':'—';
}
function finalGoalieIdentity(game,box,play,key,id){
 if(String(play?.id)!==String(game?.id||game?.gameId)||!['FINAL','OFF'].includes(play?.gameState))return null;
 const side=box?.[key],roster=play?.rosterSpots;
 if(!side?.id||play?.[key]?.id!==side.id||play[key].abbrev!==side.abbrev||!Array.isArray(roster))return null;
 const matches=roster.filter(p=>p.playerId===id&&p.teamId===side.id&&p.positionCode==='G');
 if(matches.length!==1)return null;
 const p=matches[0],name=[p.firstName?.default,p.lastName?.default];
 const fullName=name.every(n=>typeof n==='string'&&n.trim())?name.join(' '):null;
 const allowed=new RegExp('^https://assets\\.nhle\\.com/mugs/nhl/\\d{8}/[A-Z]{3}/'+id+'\\.png$');
 return {name:fullName,photo:typeof p.headshot==='string'&&allowed.test(p.headshot)?p.headshot:null};
}
function finalGoalieTeamCard(game,box,key,getName,fmt){
 const ab=game[key]?.abbrev||(key==='awayTeam'?'Hosté':'Domácí');
 const played=finalBoxscoreGoalies(game,box,key);
 const club=/^[A-Z]{3}$/.test(ab)?ab:null;
 const color=club?dashClubColor(club):'#387a9e';
 const logo=club?'<img class="final-goalie-club-logo" src="'+safe(teamLogo(club))+'" width="38" height="38" alt="">':'';
 const rows=played.map(p=>'<article class="final-goalie-player" data-final-goalie="'+p.playerId+'" data-side="'+key+'"><img class="final-goalie-portrait" hidden alt="" width="84" height="84"><div class="final-goalie-info"><strong>'+safe(getName(p))+'</strong><span class="final-goalie-role">'+(p.starter===true?'Startér':p.starter===false?'Střídající brankář':'Nastoupil v utkání')+'</span><div class="final-goalie-metrics"><span><small>ZÁKROKY</small><b>'+safe(fmt(p.saves))+' / '+safe(fmt(p.shotsAgainst))+'</b></span><span><small>SV%</small><b>'+safe(finalGoalieSavePercentage(p))+'</b></span><span><small>ČAS</small><b>'+safe(fmt(p.toi))+'</b></span></div></div></article>').join('');
 return '<div class="final-goalie-team" data-final-team="'+safe(ab)+'" style="--final-club:'+safe(color)+'"><div class="final-goalie-team-title"><span class="final-goalie-club">'+logo+'<b>'+safe(ab)+'</b></span><small>'+(key==='awayTeam'?'Hosté':'Domácí')+'</small></div>'+(rows||'<p class="final-goalie-empty">Oficiální statistiky nejsou dostupné.</p>')+'</div>';
}
async function showActualGameGoalies(game,root){
 const gameId=game?.id||game?.gameId;
 if(!gameId){root.textContent='Chybí identifikátor zápasu.';return}
 const completed=['FINAL','OFF'].includes(game?.gameState);
 root.dataset.finalBoxscore=String(completed);
 root.innerHTML='<p style="color:#9db2c6">Načítám skutečné brankáře ze zápisů NHL…</p>';
 try{
  const box=await get('https://api-web.nhle.com/v1/gamecenter/'+encodeURIComponent(gameId)+'/boxscore');
  if(!bangerIsCurrentDetail(gameId,'actualGameGoalies',root))return;
  if(String(box?.id)!==String(gameId))throw Error('Zdroj vrátil jiný zápas.');
  const getName=p=>{const n=p?.name||p?.fullName;return typeof n==='string'?n:n?.default||[p?.firstName?.default,p?.lastName?.default].filter(Boolean).join(' ')||'Jméno není dostupné'};
  const fmt=x=>x===undefined||x===null||x===''?'—':String(x);
  const cards=['awayTeam','homeTeam'].map(key=>{
   if(completed)return finalGoalieTeamCard(game,box,key,getName,fmt);
   const ab=(completed?game[key]?.abbrev:box[key]?.abbrev||game[key]?.abbrev)||(key==='awayTeam'?'Hosté':'Domácí');
   const goalies=box.playerByGameStats?.[key]?.goalies||[];
   const played=completed?finalBoxscoreGoalies(game,box,key):goalies.filter(p=>p.starter===true||/^\d+:[0-5]\d$/.test(p.toi)&&/[1-9]/.test(p.toi)||Number(p.saves)>0||Number(p.shotsAgainst)>0||p.decision);
   return '<div class="lineup-team-item" data-team="'+safe(ab)+'" style="padding:12px;border:1px solid #306a8c;border-radius:14px;background:#0b1b35"><b>'+safe(ab)+'</b>'+(played.length?played.map(p=>'<div '+(completed?'data-final-goalie="'+p.playerId+'" data-side="'+key+'" style="display:flex;align-items:flex-start;gap:12px;padding-top:10px"':'style="padding-top:10px"')+'>'+(completed?'<img hidden alt="" width="64" height="64" style="object-fit:contain;flex-shrink:0;border-radius:10px">':'')+'<div style="min-width:0;overflow-wrap:anywhere"><strong style="font-size:17px">'+safe(getName(p))+'</strong>'+(p.starter===true?' · nastoupil od začátku':completed&&p.starter===false?' · vystřídal startéra':'')+'<div style="color:#9db2c6;margin-top:6px">Zákroky '+safe(fmt(p.saves))+' / '+safe(fmt(p.shotsAgainst))+' · SV% '+safe(completed?finalGoalieSavePercentage(p):(()=>{const v=Number(p.savePctg??p.savePercentage);return Number.isFinite(v)?(v<=1?v*100:v).toFixed(1)+' %':'—'})())+' · Čas '+safe(fmt(p.toi))+'</div></div></div>').join(''):'<p style="color:#9db2c6">Oficiální statistiky nejsou dostupné.</p>')+'</div>';
  }).join('');
  root.innerHTML='<div style="margin-bottom:12px"><b style="color:#48e3ff">🥅 Skuteční brankáři zápasu</b><p style="color:#9db2c6;font-size:12px">Údaje z oficiálního zápisu NHL, nikoli předzápasové projekce.</p></div><div '+(completed?'class="final-goalie-grid"':'style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:10px"')+'>'+cards+'</div>';mergeLineupGoalieCards()
  if(completed&&root.querySelector('[data-final-goalie]')){
   try{
    const play=await bangerGetPlayByPlay(gameId);
    if(!bangerIsCurrentDetail(gameId,'actualGameGoalies',root))return;
    for(const card of root.querySelectorAll('[data-final-goalie]')){
     const identity=finalGoalieIdentity(game,box,play,card.dataset.side,Number(card.dataset.finalGoalie));
     if(identity?.name)card.querySelector('strong').textContent=identity.name;
     if(identity?.photo){const img=card.querySelector('img');img.addEventListener('error',()=>{img.hidden=true},{once:true});img.src=identity.photo;img.hidden=false}
    }
   }catch(_){/* Completed boxscore remains visible if portrait/name enrichment fails. */}
  }
 }catch(err){if(bangerIsCurrentDetail(gameId,'actualGameGoalies',root))root.innerHTML='<p style="color:#9db2c6">Skutečné statistiky brankářů se zatím nepodařilo načíst. Předzápasové projekce zde nezobrazujeme jako potvrzené starty.</p>'}
}
async function loadLineupProjection(d){const root=$('lineupProjection');if(!root)return;const native=document.body.classList.contains('fan-native');const completed=['FINAL','OFF'].includes(d.gameState);const started=completed||['LIVE','CRIT'].includes(d.gameState);if(['FINAL','OFF','LIVE','CRIT'].includes(String(d?.gameState||'').toUpperCase())){let actual=$('actualGameGoalies');if(!actual){actual=document.createElement('div');actual.id='actualGameGoalies';actual.style.marginBottom='18px';root.parentNode.insertBefore(actual,root)}showActualGameGoalies(d,actual)}const source='https://www.nhl.com/news/nhl-lineup-projections-2026-27-season';const aliases={UTA:['mammoth','utah'],WPG:['jets','winnipeg'],MTL:['canadiens','montreal'],TOR:['maple leafs','toronto'],VGK:['golden knights','vegas'],BOS:['bruins','boston'],NYR:['rangers','new york rangers'],NYI:['islanders','new york islanders'],LAK:['kings','los angeles'],TBL:['lightning','tampa bay'],SJS:['sharks','san jose'],NJD:['devils','new jersey'],CBJ:['blue jackets','columbus'],SEA:['kraken','seattle'],MIN:['wild','minnesota'],COL:['avalanche','colorado'],CHI:['blackhawks','chicago'],DET:['red wings','detroit'],FLA:['panthers','florida'],CAR:['hurricanes','carolina'],DAL:['stars','dallas'],EDM:['oilers','edmonton'],CGY:['flames','calgary'],VAN:['canucks','vancouver'],NSH:['predators','nashville'],STL:['blues','st louis'],PIT:['penguins','pittsburgh'],PHI:['flyers','philadelphia'],OTT:['senators','ottawa'],BUF:['sabres','buffalo'],ANA:['ducks','anaheim'],WSH:['capitals','washington']};root.textContent='Načítám aktuální projekce NHL…';const lineupSourcePromises=Object.fromEntries(["lineups.json","lineups_verified_snapshot.json","lineups_archive.json","nhl_rosters.json","rotowire_goalies.json","starting_goalies.json","lineups_changes.json","lineup_core_report.json","lineups_source_diagnostics.json"].map(name=>[name,fetch('./'+name+'?t='+Math.floor(Date.now()/900000),{cache:'no-store'}).catch(()=>null)]));try{const response=await lineupSourcePromises['lineups.json'];if(!response?.ok)throw Error('Zatím není dostupný aktualizovaný soubor');const data=await response.json();if($('lineupProjection')!==root||$('liveArena').classList.contains('hidden'))return;const age=Date.now()-Date.parse(data.fetchedAt||0);const fresh=data.rosterValidated===true&&age>=0&&age<36*3600000;let snapshots={};try{const sr=await lineupSourcePromises['lineups_verified_snapshot.json'];if(sr?.ok){const sd=await sr.json();snapshots=sd.teams||{}}}catch(e){}let archive={};try{const ar=await lineupSourcePromises['lineups_archive.json'];if(ar?.ok)archive=(await ar.json()).teams||{}}catch(e){}let rosterTeams={};try{const rr=await lineupSourcePromises['nhl_rosters.json'];if(rr?.ok)rosterTeams=(await rr.json()).teams||{}}catch(e){}let lineupEvidence={};try{const er=await lineupSourcePromises['lineup_core_report.json'];if(er?.ok)lineupEvidence=(await er.json()).teams||{}}catch(e){}let injuryDiagnostics={};try{const ir=await lineupSourcePromises['lineups_source_diagnostics.json'];if(ir?.ok)injuryDiagnostics=await ir.json()}catch(e){}const injuryNorm=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z]/g,'');const injuryLabels={questionable:'Nejistý start',week_to_week:'Hlášená delší absence',reported_out:'Hlášen mimo hru',reported_ir:'Hlášen na IR',reported_return:'Hlášený návrat – start nepotvrzen',injury_reported_availability_unknown:'Hlášené zranění – start neověřen'};const injuriesFor=(ab,t)=>{if(!['FUT','PRE'].includes(String(d?.gameState||'').toUpperCase()))return [];const stamp=Date.parse(t?.publishedAt||'');const checked=Date.parse(injuryDiagnostics.injuryAudit?.checkedAt||'');const now=Date.now();if(!Number.isFinite(stamp)||!Number.isFinite(checked)||checked>now||now-checked>36*3600000)return [];const entry=injuryDiagnostics.teams?.[aliases[ab]?.[0]];if(!entry||entry.team!==ab||Date.parse(entry.publishedSourceTimestamp||'')!==stamp)return [];const players=new Set(['forwards','defense','goalies','powerplay','penaltykill'].flatMap(field=>Array.isArray(t[field])?t[field].flat():[]).map(injuryNorm));const latest=new Map();for(const e of Array.isArray(entry.injuryEvidence)?entry.injuryEvidence:[]){const time=Date.parse(e?.publishedAt||'');const key=injuryNorm(e?.player);if(!key||!players.has(key)||!Object.hasOwn(injuryLabels,e.status)||!Number.isFinite(time)||time<=stamp||time>now||now-time>72*3600000||typeof e.source!=='string'||!/^https:\/\/www\.nhl\.com\/news\//.test(e.source))continue;if(!latest.has(key)||Date.parse(latest.get(key).publishedAt)<time)latest.set(key,e)}return [...latest.values()]};const find=ab=>{const match=entries=>Object.entries(entries).find(([name])=>(aliases[ab]||[ab.toLowerCase()]).some(x=>name.includes(x)))?.[1];const live=match(data.teams||{});const evidence=match(lineupEvidence);const verified=evidence?.publishedAt===live?.publishedAt&&evidence?.publicationProvenance==='validated_this_import';if(live&&fresh&&verified&&live.publishedAt&&Number.isFinite(Date.parse(live.publishedAt))&&Date.now()-Date.parse(live.publishedAt)>=0&&Date.now()-Date.parse(live.publishedAt)<36*3600000)return {...live,sourceLabel:'NHL.com',basis:'Automaticky získaná a kontrolovaná projekce',asOf:(live.publishedAt||data.fetchedAt||'').slice(0,10)};if(live&&live.publishedAt&&evidence?.publishedAt===live.publishedAt&&evidence?.publicationProvenance==='retained_previous')return {...live,basis:'Zachovaná předchozí projekce – při posledním importu nově neověřena',asOf:live.publishedAt.slice(0,10)};const dated=match(archive);const snapshot=match(snapshots);if(dated&&snapshot)return Date.parse(dated.asOf||0)>Date.parse(snapshot.asOf||0)?dated:snapshot;return dated||snapshot};let rotowireGoalies={games:[]};try{const rr=await lineupSourcePromises['rotowire_goalies.json'];if(rr?.ok)rotowireGoalies=await rr.json()}catch(e){}let startingGoalies={};try{const gr=await lineupSourcePromises['starting_goalies.json'];if(gr?.ok){const gd=await gr.json();if(Number.isFinite(Date.parse(gd.updatedAt))&&Date.now()-Date.parse(gd.updatedAt)>=0&&Date.now()-Date.parse(gd.updatedAt)<24*3600000)startingGoalies=gd}}catch(e){}let lineupChanges={};try{const cr=await lineupSourcePromises['lineups_changes.json'];if(cr?.ok)lineupChanges=(await cr.json()).teams||{}}catch(e){}const changePanel=ab=>{const entry=Object.entries(lineupChanges).find(([key])=>(aliases[ab]||[ab.toLowerCase()]).some(x=>key.includes(x)))?.[1];if(!entry?.events?.length)return '<p style="font-size:13px;color:#9db2c6">'+safe(ab)+': žádná zaznamenaná změna mezi projekcemi.</p>';const stamp=Date.parse(entry.updatedAt||0);const stale=!Number.isFinite(stamp)||Date.now()-stamp>72*3600000;const items=entry.events.slice(0,12).map(e=>'<div class="native-projection-change" style="padding:6px 0;border-bottom:1px solid #29455d"><span style="color:'+(e.type==='added'?'#75edb3':e.type==='removed'?'#ffcb81':'#48e3ff')+'">'+(e.type==='added'?'＋':e.type==='removed'?'−':'↔')+'</span> '+safe(e.player)+' <small style="color:#9db2c6">'+safe(e.type==='added'?'Nově v projekci · '+e.to:e.type==='removed'?'Chybí v projekci · '+e.from:e.from+' → '+e.to)+'</small></div>').join('');return '<div class="native-projection-info" style="--projection-club:'+safe(dashClubColor(ab))+';padding:12px;border:1px solid #306a8c;border-radius:12px;background:#0b1b35"><b>'+safe(ab)+'</b><p style="font-size:12px;color:'+(stale?'#ffcb81':'#9db2c6')+'">'+(stale?'Historický záznam · ':'')+safe(new Date(stamp).toLocaleString('cs-CZ'))+' · rozdíl projekcí, nikoli potvrzená změna</p>'+items+(entry.events.length>12?'<small>Dalších '+(entry.events.length-12)+' změn</small>':'')+'</div>'};const timeline=()=>{const events=[];for(const ab of [d.awayTeam?.abbrev,d.homeTeam?.abbrev]){if(!ab)continue;const t=find(ab);if(t?.asOf){const time=Date.parse(t.asOf+'T12:00:00Z');if(Number.isFinite(time)&&time<=Date.now()+86400000)events.push({time,dateOnly:t.asOf,team:ab,icon:'🧩',title:'Projekce sestavy',detail:'Publikováno '+t.asOf+' · '+(t.sourceLabel||'zdroj'),url:t.source||''})}const change=Object.entries(lineupChanges).find(([key])=>(aliases[ab]||[ab.toLowerCase()]).some(x=>key.includes(x)))?.[1];if(change?.events?.length){const time=Date.parse(change.updatedAt||'');if(Number.isFinite(time)&&time<=Date.now()+60000)events.push({time,team:ab,icon:'🔄',title:'Změny mezi projekcemi',detail:change.events.length+' zaznamenaných rozdílů · nejde o potvrzenou sestavu',url:change.source||''})}const goalie=selectPregameGoalie(d,ab,startingGoalies,rotowireGoalies);if(goalie?.name&&goalie?.status==='projected'&&goalie?.source){const time=Date.parse(goalie.checkedAt||'');const roster=Object.entries(rosterTeams).find(([key])=>(aliases[ab]||[ab.toLowerCase()]).some(x=>key.includes(x)))?.[1];if(Number.isFinite(time)&&time<=Date.now()+60000&&Date.now()-time<24*3600000&&roster?.goalies?.some(x=>x.toLowerCase()===goalie.name.toLowerCase()))events.push({time,team:ab,icon:'🥅',title:'Předpokládaný brankář',detail:goalie.name+' · start není potvrzen',url:goalie.source})}}events.sort((a,b)=>b.time-a.time);return events.length?'<div style="border-left:2px solid #296e8d;margin:12px 0 24px 9px;padding-left:16px">'+events.slice(0,12).map(e=>'<div style="position:relative;padding:0 0 17px"><span style="position:absolute;left:-27px;top:0;background:#0b1b35;border-radius:50%;padding:3px">'+e.icon+'</span><small style="color:#9db2c6">'+safe(e.team)+' · '+safe(native&&e.dateOnly?e.dateOnly+' · čas vydání neznámý':new Date(e.time).toLocaleString('cs-CZ',{dateStyle:'short',timeStyle:'short'}))+'</small><div><b>'+safe(e.title)+'</b></div><p style="font-size:13px;color:#9db2c6;margin:4px 0">'+safe(e.detail)+'</p>'+(e.url&&/^https:\/\//.test(e.url)?'<a style="font-size:12px" href="'+safe(e.url)+'" target="_blank" rel="noopener noreferrer">Zdroj ↗</a>':'')+'</div>').join('')+'</div>':'<p style="color:#9db2c6">Zatím nejsou dostupné datované předzápasové události.</p>'};const goaliePanel=ab=>{if(['FUT','PRE'].includes(d.gameState))return '<div data-fan-goalie-team="'+safe(ab)+'" aria-live="polite">Načítám údaje RotoWire…</div>';const t=find(ab);const roster=Object.entries(rosterTeams).find(([name])=>(aliases[ab]||[ab.toLowerCase()]).some(x=>name.includes(x)))?.[1];const candidates=(t?.goalies?.length?t.goalies:roster?.goalies||[]);const external=selectPregameGoalie(d,ab,startingGoalies,rotowireGoalies);const status=external?.status;const validStatus=status==='confirmed'||status==='projected';const player=external?.name;const listed=player&&candidates.some(x=>x.toLowerCase()===String(player).toLowerCase());const checkedAt=external?.checkedAt;const goalieSource=external?.source;const dated=checkedAt&&Number.isFinite(Date.parse(checkedAt))&&Date.now()-Date.parse(checkedAt)>=0&&Date.now()-Date.parse(checkedAt)<24*3600000;const sourced=typeof goalieSource==='string'&&/^https:\/\//.test(goalieSource);const verified=validStatus&&listed&&dated&&sourced;const label=verified?(status==='confirmed'?'Potvrzený start':'Předpokládaný start'):(validStatus&&checkedAt&&!dated?'Neaktuální údaj o brankáři – start neověřen':'Start neznámý');const color=verified?(status==='confirmed'?'#75edb3':'#ffce81'):'#9db2c6';return '<div style="padding:12px;border:1px solid #306a8c;border-radius:12px;background:#0b1b35"><b>'+safe(ab)+'</b><p style="color:'+color+';margin:8px 0">'+safe(label)+'</p>'+(verified?'<b>'+safe(player)+'</b><p style="font-size:12px;color:#9db2c6">Ověřeno '+safe(new Date(checkedAt).toLocaleString('cs-CZ'))+' · '+safe(Math.floor((Date.now()-Date.parse(checkedAt))/60000))+' min zpět · '+safe(status==='confirmed'?'Potvrzení zdrojem':'Pouze předpoklad zdroje')+'</p><a href="'+safe(goalieSource)+'" target="_blank" rel="noopener noreferrer">Zdroj potvrzení ↗</a>':'<small style="color:#9db2c6">Bez aktuálního ověření začínajícího brankáře. Možnosti na soupisce: '+(candidates.length?candidates.map(safe).join(' · '):'neznámé')+'</small>')+'</div>'};const pregameNotes=ab=>{const t=find(ab);const stamp=Date.parse((t?.asOf||'')+'T00:00:00Z');const old=!Number.isFinite(stamp)||Date.now()-stamp>48*3600000;const notes=[];if(t?.injured&&!/^(none|no injuries|n\/a)$/i.test(t.injured.trim()))notes.push('🏥 Zranění v původní projekci: '+t.injured);for(const e of injuriesFor(ab,t))notes.push('⚠ '+e.player+': '+injuryLabels[e.status]);if(t?.scratched&&(!native||!/^(none|n\/a|no scratches)$/i.test(t.scratched.trim())))notes.push('🚫 Mimo sestavu: '+t.scratched);return '<div class="native-projection-info" style="--projection-club:'+safe(dashClubColor(ab))+';padding:11px 13px;border:1px solid #29455d;border-radius:12px;background:#0b1b35"><b>'+safe(ab)+'</b> <small style="color:'+(old?'#ffcb81':'#9db2c6')+'">'+(t?safe(t.asOf||'datum neznámé')+(old?' · starší projekce':' · projekce'):'bez projekce')+'</small><p style="margin:7px 0;font-size:13px;color:#a9c0d3">'+(notes.length?notes.map(safe).join(native?'</p><p class="native-projection-note">':' · '):'Bez nových informací ve zdroji; stav zranění není ověřen.')+'</p>'+(t?.source?'<a style="font-size:12px" href="'+safe(t.source)+'" target="_blank" rel="noopener noreferrer">Zdroj ↗</a>':'')+'</div>'};const render=(ab,side)=>{const t=find(ab);const injuries=injuriesFor(ab,t);const playerLabel=name=>{const e=injuries.find(x=>injuryNorm(x.player)===injuryNorm(name));return safe(name)+(e?' <span class="lineup-injury-marker" style="color:#ffcb81;font-size:.8em" title="'+safe(injuryLabels[e.status])+'">⚠ '+safe(injuryLabels[e.status])+'</span>':'')};const injuryPanel=injuries.length?'<div style="border:1px solid #8e6539;border-radius:10px;padding:10px;margin:10px 0;color:#ffcb81;font-size:13px;overflow-wrap:anywhere"><b>Novější informace o zranění</b><div>Formace níže je starší než tato zpráva. Nejde o potvrzenou absenci ani sestavu.</div>'+injuries.map(e=>'<div style="margin-top:5px">'+safe(e.player)+' · '+safe(injuryLabels[e.status])+' · '+safe(new Date(e.publishedAt).toLocaleDateString('cs-CZ'))+' <a href="'+safe(e.source)+'" target="_blank" rel="noopener noreferrer">NHL ↗</a></div>').join('')+'</div>':'';const stamp=t?.asOf?Date.parse(t.asOf+'T00:00:00Z'):NaN;const days=Number.isFinite(stamp)?Math.floor((Date.now()-stamp)/86400000):null;const ageLabel=days===null?'Datum projekce neznámé':days>2?'Starší projekce – ověř aktuální změny':days>=0?'Nedávná projekce – sestava se může změnit':'Datum zdroje v budoucnu – zkontroluj';const trustLabel=days===null||days<0?'Aktuálnost neověřena':days>2?'Historická projekce, nikoli potvrzená sestava':'Nedávná projekce, nikoli potvrzená sestava';const roster=Object.entries(rosterTeams).find(([name])=>(aliases[ab]||[ab.toLowerCase()]).some(x=>name.includes(x)))?.[1];let comparisonFirst=null;const comparisonView=async(a,b)=>{await Promise.allSettled([a.advancedPromise,b.advancedPromise].filter(Boolean));const modal=document.getElementById('bangerPlayerModal');if(!modal)return;const columns=[a,b];const metrics=[['Zápasy','gamesPlayed'],['Góly','goals'],['Asistence','assists'],['Body','points'],['Body / zápas','pointsPerGame'],['Střely na branku','shots'],['Hity','hits'],['Bloky','blockedShots'],['Čas na ledě / zápas','avgToi'],['Body v přesilovce','powerPlayPoints']];modal.innerHTML='<section style="width:min(100%,650px);max-height:90vh;overflow:auto;background:#0b1b35;border:1px solid #48e3ff;border-radius:18px;padding:16px;color:white"><button data-close-player style="float:right;background:#17385b;color:white;border:1px solid #48e3ff;border-radius:8px;padding:7px 12px">✕</button><h2 style="color:#48e3ff">⚔️ Porovnání hráčů</h2><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">'+columns.map(x=>'<div style="text-align:center;min-width:0">'+(x.photo?'<img src="'+safe(x.photo)+'" alt="" style="height:90px;max-width:100%;object-fit:contain">':'')+'<b style="display:block;overflow-wrap:anywhere">'+safe(x.name)+'</b><small>'+safe(x.ab)+' · '+safe(x.formation)+'</small></div>').join('')+'</div><div style="margin-top:16px">'+metrics.map(([label,key])=>{const values=columns.map(x=>{const t=x.season;if(key==='pointsPerGame')return Number(t.gamesPlayed)>0&&t.points!=null?Number(t.points)/Number(t.gamesPlayed):null;if(key==='avgToi')return t.avgToi??t.averageTimeOnIce??null;const alternatives={shots:['shots','shotsOnGoal'],hits:['hits'],blockedShots:['blockedShots','blockedShotAttempts','blocks'],powerPlayPoints:['powerPlayPoints','ppPoints']};const keys=alternatives[key]||[key];return keys.map(k=>t[k]).find(v=>v!==undefined&&v!==null)??null});const numeric=v=>{if(v===null||v===undefined)return null;if(key==='avgToi'&&typeof v==='string'&&/^\\d+:\\d{2}$/.test(v)){const [m,sec]=v.split(':').map(Number);return m+sec/60}const n=Number(v);return Number.isFinite(n)?n:null};const n0=numeric(values[0]),n1=numeric(values[1]);const fmt=v=>{if(v==null)return '–';if(key==='avgToi'){let seconds;if(typeof v==='string'&&/^\d+:\d{2}$/.test(v)){const parts=v.split(':').map(Number);seconds=parts[0]*60+parts[1]}else{const n=Number(v);if(!Number.isFinite(n))return '–';seconds=n}const total=Math.round(seconds);return Math.floor(total/60)+':'+String(total%60).padStart(2,'0')+' min'}if(key==='pointsPerGame'&&Number.isFinite(Number(v)))return Number(v).toFixed(2);return String(v)};const c0=n0!==null&&n1!==null&&n0>n1?'#75edb3':'#48e3ff',c1=n0!==null&&n1!==null&&n1>n0?'#75edb3':'#48e3ff';return '<div style="display:grid;grid-template-columns:1fr 1.3fr 1fr;align-items:center;text-align:center;padding:9px 0;border-bottom:1px solid #29455d"><b style="color:'+c0+'">'+safe(fmt(values[0]))+'</b><small>'+safe(label)+'</small><b style="color:'+c1+'">'+safe(fmt(values[1]))+'</b></div>'}).join('')+'</div><h3 style="color:#48e3ff">Forma za posledních 5 zápasů</h3><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">'+columns.map(x=>'<div><b>'+safe(x.recent.reduce((n,g)=>n+(Number(g.goals)||0)+(Number(g.assists)||0),0))+' bodů</b><div style="display:flex;align-items:end;height:75px;gap:4px">'+x.recent.slice(0,5).reverse().map(g=>'<div style="flex:1;background:linear-gradient(#50e8ff,#1766ac);height:'+Math.max(5,((Number(g.goals)||0)+(Number(g.assists)||0))*22)+'px;border-radius:4px 4px 0 0"></div>').join('')+'</div></div>').join('')+'</div><p style="font-size:12px;color:#9db2c6">Oficiální statistiky NHL. Formace jsou pouze projekce.</p><button id="bangerResetCompare" style="padding:10px;border-radius:9px;background:#17385b;color:white;border:1px solid #48e3ff">Nové porovnání</button></section>';modal.querySelector('#bangerResetCompare').onclick=()=>{comparisonFirst=null;modal.remove()}};const playerDetails=async(name,ab,formation)=>{let modal=document.getElementById('bangerPlayerModal');if(!modal){modal=document.createElement('div');modal.id='bangerPlayerModal';modal.style.cssText='position:fixed;inset:0;background:#020916e8;z-index:99999;display:grid;place-items:center;padding:14px;overflow:auto';modal.addEventListener('click',e=>{if(e.target===modal||e.target.closest('[data-close-player]'))modal.remove()});document.body.appendChild(modal)}modal.innerHTML='<section style="width:min(100%,430px);max-height:90vh;overflow:auto;background:#0b1b35;border:1px solid #48e3ff;border-radius:18px;padding:20px;color:white;box-shadow:0 0 36px #00bfff44"><button data-close-player style="float:right;background:#17385b;color:white;border:1px solid #48e3ff;border-radius:8px;padding:6px 11px">✕</button><h2 style="color:#48e3ff;margin:0 0 8px">'+safe(name)+'</h2><p>'+safe(ab)+' · '+safe(formation)+' · projekce sestavy</p><p id="bangerPlayerData">Načítám oficiální údaje NHL…</p></section>';const target=modal.querySelector('#bangerPlayerData');try{const rosterEntry=Object.entries(rosterTeams).find(([key,v])=>v.abbrev===ab||(aliases[ab]||[]).some(x=>key.includes(x)))?.[1];const norm=x=>String(x||'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().replace(/[^a-z]/g,'');let idEntry=Object.entries(rosterEntry?.playerIds||{}).find(([playerName])=>norm(playerName)===norm(name));if(!idEntry){try{const first=await get('https://api.nhle.com/stats/rest/en/skater/summary',0);const total=Math.min(Number(first.total||first.totalRecords||1000),1600);const batches=[...(first.data||[])];for(let offset=100;offset<total&&!idEntry;offset+=400){const offsets=[offset,offset+100,offset+200,offset+300].filter(x=>x<total);const results=await Promise.allSettled(offsets.map(x=>get('https://api.nhle.com/stats/rest/en/skater/summary',x)));for(const r of results)if(r.status==='fulfilled')batches.push(...(r.value.data||[]));const found=batches.find(p=>norm(p.skaterFullName||p.playerName)===norm(name)&&(!p.teamAbbrevs||String(p.teamAbbrevs).includes(ab)));if(found?.playerId)idEntry=[name,found.playerId]}}catch(err){console.warn('Fallback NHL ID lookup unavailable',err)}}if(!idEntry)throw Error('ID hráče není v aktuálních dostupných datech NHL. Zkus to po další aktualizaci.');const detailResponse=await fetch('https://xxwqeiuyislnoxsmjuul.supabase.co/functions/v1/nhl-feed?kind=player&id='+encodeURIComponent(idEntry[1]),{headers:{apikey:'sb_publishable_SfeHMIvUkYTuD3jCrWub8w_fPIY0B-G'}});if(!detailResponse.ok)throw Error('NHL feed HTTP '+detailResponse.status);const p=await detailResponse.json();if(!document.contains(target))return;const season=(p.featuredStats?.regularSeason?.subSeason||{});const recent=Array.isArray(p.last5Games)?p.last5Games:[];const isGoalie=p.position==='G';const stat=isGoalie?'Zápasy: '+(season.gamesPlayed??'–')+' · Výhry: '+(season.wins??'–')+' · Úspěšnost: '+(season.savePctg==null?'–':(season.savePctg*100).toFixed(1)+' %'):'Zápasy: '+(season.gamesPlayed??'–')+' · Góly: '+(season.goals??'–')+' · Asistence: '+(season.assists??'–')+' · Body: '+(season.points??'–');const lastFive=recent.slice(0,5).reverse();const pts=lastFive.map(g=>(Number(g.goals)||0)+(Number(g.assists)||0));const maxPoints=Math.max(1,...pts);const trend=!isGoalie&&pts.length?'<h3 style="color:#48e3ff">📈 Forma · body v posledních zápasech</h3><div style="display:flex;align-items:end;gap:10px;height:125px;border-bottom:1px solid #4b7795;padding:6px 4px 0">'+pts.map((v,i)=>'<div style="flex:1;min-width:0;text-align:center"><b style="font-size:12px;color:#a7eaff">'+v+'</b><div style="height:'+Math.max(5,Math.round(v/maxPoints*78))+'px;background:linear-gradient(180deg,#50e8ff,#1766ac);border-radius:5px 5px 0 0"></div><small style="font-size:10px;color:#a9bfd1">'+safe(lastFive[i].opponentAbbrev||'')+'</small></div>').join('')+'</div><p style="font-size:12px;color:#9db2c6">Zleva nejstarší → nejnovější zápas</p>':'';const toMinutes=g=>{const raw=g.toi||g.timeOnIce;if(typeof raw==='string'&&/^\\d+:\\d{2}$/.test(raw)){const [m,sec]=raw.split(':').map(Number);return m+sec/60}return typeof raw==='number'&&raw>0?raw:null};const times=recent.map(toMinutes).filter(x=>x!==null);const avg=times.length?times.reduce((a,b)=>a+b,0)/times.length:null;const avgToi=avg===null?'Nedostupné':Math.floor(avg)+':'+String(Math.round((avg%1)*60)).padStart(2,'0');const pp=season.powerPlayPoints??season.ppPoints;const ppGoals=season.powerPlayGoals??season.ppGoals;const extraStats=!isGoalie?'<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:12px 0"><div style="padding:10px;background:#123456;border-radius:9px"><small>Průměrný čas na ledě · sezóna</small><div data-player-avgtoi style="font-size:20px;color:#48e3ff">Načítám…</div></div><div style="padding:10px;background:#123456;border-radius:9px"><small>Body v přesilovce · sezóna</small><div style="font-size:20px;color:#48e3ff">'+safe(pp??'Nedostupné')+'</div></div></div>'+(ppGoals!=null?'<p style="font-size:13px;color:#9db2c6">Góly v přesilovce: '+safe(ppGoals)+'</p>':''):'';const advancedId=encodeURIComponent(idEntry[1]);const advancedBase='https://xxwqeiuyislnoxsmjuul.supabase.co/functions/v1/nhl-feed?kind=playeradvanced&id='+advancedId+'&report=';const advancedHeaders={apikey:'sb_publishable_SfeHMIvUkYTuD3jCrWub8w_fPIY0B-G'};const advancedPromise=Promise.allSettled(['realtime','timeonice','summary'].map(async report=>{const response=await fetch(advancedBase+report,{headers:advancedHeaders});if(!response.ok)throw Error('NHL advanced '+response.status);const json=await response.json();return {report,data:json.data?.[0]||null}})).then(results=>{for(const result of results){if(result.status!=='fulfilled'||!result.value.data)continue;const {report,data}=result.value;if(report==='realtime'){season.hits??=data.hits;season.blockedShots??=data.blockedShotAttempts??data.blockedShots??data.blocks}if(report==='timeonice'||report==='summary'){season.avgToi??=data.timeOnIcePerGame??data.avgTimeOnIce??data.averageTimeOnIce??data.timeOnIcePerGameFormatted}}return season}).catch(()=>season);const playerRecord={name,ab,formation,season,recent,photo:p.headshot||'',position:p.position,advancedPromise};const photo=p.headshot?'<img alt="" src="'+safe(p.headshot)+'" style="width:110px;height:110px;object-fit:contain;border-radius:12px;background:#16385b">':'';target.innerHTML='<div style="display:flex;gap:15px;align-items:center">'+photo+'<div><b>#'+safe(p.sweaterNumber||'–')+' · '+safe(p.position||'')+'</b><p style="font-size:12px;color:#9db2c6">Oficiální NHL API</p></div></div><h3 style="color:#48e3ff">Aktuální sezóna</h3><p>'+safe(stat)+'</p>' +extraStats+trend+'<h3 style="color:#48e3ff">Posledních pět zápasů</h3>'+(recent.length?recent.slice(0,5).map(g=>'<div style="border-bottom:1px solid #29455d;padding:7px 0">'+safe(g.gameDate||'')+' · '+safe(g.opponentAbbrev||'')+' · '+safe(isGoalie?'Zákroky '+(g.saves??'–'):'G '+(g.goals??0)+' / A '+(g.assists??0))+'</div>').join(''):'<p style="color:#9db2c6">Údaje za posledních pět zápasů nejsou dostupné.</p>')+'<p style="font-size:12px;color:#9db2c6">Statistiky se načítají z NHL; formace je pouze projekce.</p>';const compareButton=document.createElement('button');compareButton.textContent=comparisonFirst?'⚔️ Porovnat s '+comparisonFirst.name:'⚔️ Vybrat k porovnání';compareButton.style.cssText='margin:14px 0;padding:11px 15px;border-radius:10px;background:#13416a;color:#fff;border:1px solid #48e3ff;cursor:pointer;width:100%';target.appendChild(compareButton);advancedPromise.then(()=>{if(!target.isConnected)return;const node=target.querySelector('[data-player-avgtoi]');if(!node)return;const raw=season.avgToi??season.averageTimeOnIce??null;if(raw==null){node.textContent='Nedostupné';return}let seconds;if(typeof raw==='string'&&/^\d+:\d{2}$/.test(raw)){const [m,sec]=raw.split(':').map(Number);seconds=m*60+sec}else seconds=Number(raw);if(!Number.isFinite(seconds)||seconds<0){node.textContent='Nedostupné';return}const total=Math.round(seconds);node.textContent=Math.floor(total/60)+':'+String(total%60).padStart(2,'0')+' min'});compareButton.onclick=()=>{if(!comparisonFirst||comparisonFirst.name===name&&comparisonFirst.ab===ab){comparisonFirst=playerRecord;modal.remove();return}const first=comparisonFirst;comparisonFirst=null;comparisonView(first,playerRecord)}}catch(err){if(document.contains(target))target.textContent='Oficiální detail není nyní dostupný: '+err.message}};root.addEventListener('click',e=>{const btn=e.target.closest('[data-lineup-player]');if(!btn||!root.contains(btn))return;playerDetails(btn.dataset.lineupPlayer,btn.dataset.team,btn.dataset.formation)});const projectionName=name=>'<span class="native-projection-name">'+playerLabel(name)+'</span>';const rows=(items,label,currentAb)=>{const isF=label==='Útoky';const count=isF?3:2;const allPartial=(Array.isArray(t?.partialFormations)?t.partialFormations:[]).filter(row=>row&&row.group===(isF?'forwards':'defense'));const partial=allPartial.filter(row=>Number.isInteger(row.sourceLine)&&row.sourceLine>=1&&row.sourceLine<=(isF?4:3)&&allPartial.filter(p=>p.sourceLine===row.sourceLine).length===1);const unknown=allPartial.filter(row=>!partial.includes(row));if(!items?.length&&!allPartial.length)return '';const slots=[];const n=Math.max((items||[]).length+partial.length,...partial.map(row=>row.sourceLine));let cursor=0;for(let i=1;i<=n;i++){const row=partial.find(p=>p.sourceLine===i);slots.push(row||items?.[cursor++]);}slots.push(...unknown);return '<h4 style="margin:18px 0 8px;color:#48e3ff">'+label+'</h4>'+slots.map((line,i)=>{if(line&&!Array.isArray(line)){const verified=Array.isArray(line.verifiedPlayers)?line.verifiedPlayers.filter(x=>typeof x==='string').slice(0,count):[];return '<div class="lineup-formation" style="padding:12px;overflow-wrap:anywhere"><span class="lineup-formation-label">'+(unknown.includes(line)?'Neúplná formace – pořadí neověřeno':(i+1)+'. '+(isF?'útok':'obrana'))+'</span><div>'+verified.map(playerLabel).join(' · ')+'</div><small style="color:#ffcf82">Neověřený hráč: '+(count-verified.length)+' · neúplná formace, pozice nepotvrzeny</small></div>'}if(!Array.isArray(line)||line.length!==count)return '';const positions=isF?[{x:16,y:54},{x:50,y:30},{x:84,y:54}]:[{x:31,y:49},{x:69,y:49}];const players=line.map((name,j)=>'<button type="button" data-lineup-player="'+safe(name)+'" data-team="'+safe(currentAb)+'" data-formation="'+safe((isF?'Útok ':'Obrana ')+(i+1))+'" aria-label="Detail hráče '+safe(name)+'" style="cursor:pointer;color:white;border:0;background:transparent;padding:0;position:absolute;left:'+positions[j].x+'%;top:'+positions[j].y+'%;transform:translate(-50%,-50%);width:31%;text-align:center;z-index:2"><div style="width:25px;height:25px;margin:auto;border-radius:50%;border:2px solid #7eeaff;background:#092a4e;box-shadow:0 0 9px #23cfff88;display:grid;place-items:center;color:white;font-size:10px;font-weight:bold">'+(isF?['LW','C','RW'][j]:'D'+(j+1))+'</div><div style="margin-top:3px;padding:3px 2px;border-radius:5px;background:#06162fe6;font-size:11px;line-height:1.25;overflow-wrap:anywhere">'+safe(name)+'</div></button>').join('');return '<details class="lineup-formation"><summary><span class="lineup-formation-label">'+(i+1)+'. '+(isF?'útok':'obrana')+'</span><span class="lineup-formation-names">'+line.map(native?projectionName:playerLabel).join(native?'':' · ')+'</span><span class="lineup-formation-hint">Hřiště</span></summary><div class="lineup-rink-note">Předzápasová projekce, nikoli potvrzené postavení na ledě</div><div class="match-lineup-rink" style="position:relative;height:128px;margin-top:6px;border:2px solid #72c6e5;border-radius:26px;overflow:hidden;background:repeating-linear-gradient(90deg,#123456 0%,#123456 32%,#164266 33%,#123456 34%,#123456 66%,#164266 67%,#123456 68%);box-shadow:inset 0 0 24px #021226"><div style="position:absolute;inset:0;pointer-events:none;background:linear-gradient(90deg,transparent 31%,#ed526d88 31.5%,transparent 32%,transparent 68%,#ed526d88 68.5%,transparent 69%)"></div><div style="position:absolute;left:50%;top:50%;width:70px;height:70px;transform:translate(-50%,-50%);border:1px solid #8ed5f577;border-radius:50%;pointer-events:none"></div>'+players+'</div></details>'}).join('')};return '<section class="native-projection-team" style="--projection-club:'+safe(dashClubColor(ab))+';min-width:0;padding:16px;border:1px solid #306a8c;border-radius:16px;background:#0b1b35"><h3>'+ (native&&/^[A-Z]{3}$/.test(ab)?'<img class="native-projection-logo" width="28" height="28" alt="" src="https://assets.nhle.com/logos/nhl/svg/'+safe(ab)+'_dark.svg">':'')+safe(ab)+' <small style="font-weight:400;color:#9db2c6">'+side+'</small></h3>'+(t?'<p style="color:'+(days!==null&&days>2?'#ffcb81':'#9db2c6')+';font-size:13px">'+(native?'<span class="native-projection-status">'+safe(started?'Týmová projekce · nikoli zápis utkání':trustLabel)+'</span><span class="native-projection-provenance">'+safe(ageLabel)+' · '+safe(t.basis||'Projekce')+' · '+safe(t.sourceLabel||'Zdroj')+' · '+safe(t.asOf||'')+'</span>':safe(ageLabel)+' · '+safe(trustLabel)+' · '+safe(t.basis||'Projekce')+' · '+safe(t.sourceLabel||'Zdroj')+' · '+safe(t.asOf||''))+'</p>'+injuryPanel+rows(t.forwards,'Útoky',ab)+rows(t.defense,'Obrana',ab)+(()=>{const alignment=t.projectedAlignment;const names=items=>Array.isArray(items)?items.filter(x=>typeof x==='string').map(safe).join(' · '):'';let out='';if(alignment?.forwards===11&&alignment?.defense===7&&alignment.extraForwardUnit?.length===2&&alignment.extraDefenders?.length===1){out+='<h4>Projekce 11+7</h4><p>Útočná dvojice: '+names(alignment.extraForwardUnit)+'</p><p>Sedmý obránce: '+names(alignment.extraDefenders)+'</p>'}const partial=Array.isArray(t.partialFormations)?t.partialFormations:[];if(partial.length||(!out&&((t.forwards?.length||0)<4||(t.defense?.length||0)<3))){out+='<p style="color:#ffcf82">Neúplná projekce – chybějící údaje nejsou ověřeny.</p>'}return out})()+(t.powerplay?.length?'<h4 style="color:#48e3ff;margin:16px 0 8px">Projekce přesilovek</h4>'+t.powerplay.map((unit,i)=>'<div class="native-projection-special" style="padding:9px 0;border-bottom:1px solid #29455d"><small style="color:#86a8c1">PP'+(i+1)+'</small><div style="overflow-wrap:anywhere">'+(Array.isArray(unit)?unit.map(playerLabel).join(' · '):safe(unit))+'</div></div>').join(''):'')+(native&&Array.isArray(t.penaltykill)&&t.penaltykill.length?'<h4>Projekce oslabení</h4>'+t.penaltykill.map((unit,i)=>'<div class="native-projection-special"><small>PK'+(i+1)+'</small><div>'+ (Array.isArray(unit)?unit.map(playerLabel).join(' · '):safe(unit))+'</div></div>').join(''):'')+(t.source?'<p><a href="'+safe(t.source)+'" target="_blank" rel="noopener noreferrer">Otevřít zdroj sestavy ↗</a></p>':''):(roster?'<p style="color:#ffcf82"><b>Aktuální soupiska NHL – nikoli projekce formací.</b> Pořadí hráčů neodpovídá útočným řadám ani obranným dvojicím.</p><h4 style="color:#48e3ff">Útočníci</h4><p>'+roster.forwards.map(safe).join(' · ')+'</p><h4 style="color:#48e3ff">Obránci</h4><p>'+roster.defense.map(safe).join(' · ')+'</p><h4 style="color:#48e3ff">Brankáři (start nepotvrzen)</h4><p>'+roster.goalies.map(safe).join(' · ')+'</p>':'<p>Pro tento tým zatím nemáme ověřenou projekci ani soupisku.</p>'))+'</section>'};if($('lineupProjection')!==root||$('liveArena').classList.contains('hidden'))return;root.innerHTML=(native&&started?'<p class="native-projection-warning">'+(completed?'Zápas skončil.':'Zápas probíhá.')+' Níže jsou poslední dostupné týmové projekce, nikoli historicky doložená předzápasová sestava tohoto utkání. Skutečné údaje jsou v záložce Sestavy.</p>':'')+'<div class="lineup-source-strip" style="display:flex;justify-content:space-between;align-items:center;gap:7px;flex-wrap:wrap;margin:0 0 7px"><div><div style="font-size:11px;color:#9db2c6">Týmové projekce podle poslední aktualizace ·  '+safe(new Date(data.fetchedAt).toLocaleString('cs-CZ'))+'</div></div><a style="font-size:12px" href="'+source+'" target="_blank" rel="noopener noreferrer">NHL.com ↗</a></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:10px;margin-bottom:15px">'+'<div class="lineup-team-item" data-team="'+safe(d.awayTeam?.abbrev||'HOSTÉ')+'">'+goaliePanel(d.awayTeam?.abbrev||'HOSTÉ')+'</div><div class="lineup-team-item" data-team="'+safe(d.homeTeam?.abbrev||'DOMÁCÍ')+'">'+goaliePanel(d.homeTeam?.abbrev||'DOMÁCÍ')+'</div>'+'</div><details style="border:1px solid #306a8c;border-radius:12px;margin:10px 0;background:#0b1b35"><summary style="cursor:pointer;padding:13px 15px;color:#48e3ff;font-weight:600">🕒 '+(native?'Historie zdrojů projekcí':'Časová osa před zápasem')+'</summary><div style="padding:0 15px 10px"><p style="font-size:12px;color:#9db2c6">Historie zdrojů. U projekcí může být známé jen datum, ne přesný čas vydání.</p>'+timeline()+'</div></details><details style="border:1px solid #306a8c;border-radius:12px;margin:10px 0;background:#0b1b35"><summary style="cursor:pointer;padding:13px 15px;color:#48e3ff;font-weight:600">🔄 Změny v projekcích</summary><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:10px;padding:0 12px 12px">'+changePanel(d.awayTeam?.abbrev||'HOSTÉ')+changePanel(d.homeTeam?.abbrev||'DOMÁCÍ')+'</div></details><details style="border:1px solid #306a8c;border-radius:12px;margin:10px 0;background:#0b1b35"><summary style="cursor:pointer;padding:13px 15px;color:#48e3ff;font-weight:600">📋 Zranění a hráči mimo sestavu</summary><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:10px;padding:0 12px 12px">'+pregameNotes(d.awayTeam?.abbrev||'HOSTÉ')+pregameNotes(d.homeTeam?.abbrev||'DOMÁCÍ')+'</div></details><details open style="border:1px solid #306a8c;border-radius:12px;margin:10px 0;background:#0b1b35"><summary style="cursor:pointer;padding:13px 15px;color:#48e3ff;font-weight:600">🧩 Projekce formací vybraného týmu</summary><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:12px;padding:0 12px 12px">'+'<div class="lineup-team-item" data-team="'+safe(d.awayTeam?.abbrev||'HOSTÉ')+'">'+render(d.awayTeam?.abbrev||'HOSTÉ','hosté')+'</div><div class="lineup-team-item" data-team="'+safe(d.homeTeam?.abbrev||'DOMÁCÍ')+'">'+render(d.homeTeam?.abbrev||'DOMÁCÍ','domácí')+'</div>'+'</div></details>';/* Priorita: formace, absence, změny, historie. Přesouváme pouze hotové DOM panely. */const lineupPanels=Array.from(root.children).filter(el=>el.tagName==='DETAILS');const priority=['Projekce formací','Zranění a hráči','Změny v projekcích',native?'Historie zdrojů':'Časová osa'];priority.forEach(label=>{const panel=lineupPanels.find(el=>el.querySelector('summary')?.textContent.includes(label));if(panel)root.appendChild(panel)});if(native){for(const img of root.querySelectorAll('.native-projection-logo')){const hide=()=>{img.hidden=true};img.addEventListener('error',hide,{once:true});if(img.complete&&!img.naturalWidth)hide()}for(const panel of lineupPanels){if(!panel.querySelector('summary')?.textContent.includes('Projekce formací'))panel.open=false;}}mergeLineupGoalieCards();for(const slot of root.querySelectorAll('[data-fan-goalie-team]'))loadFanGoaliePanel(d,slot,undefined,Date.now(),[slot.dataset.fanGoalieTeam]);}catch(err){if(!root.isConnected||$('lineupProjection')!==root||$('liveArena').classList.contains('hidden'))return;root.innerHTML='<p class="adv-explain">Automatické projekce zatím nejsou dostupné. Aktualizační úloha musí nejprve úspěšně proběhnout.</p><a class="btn" href="'+source+'" target="_blank" rel="noopener noreferrer">NHL.com – předpokládané sestavy ↗</a>';if(['FUT','PRE'].includes(d.gameState)){const slot=document.createElement('div');slot.className='match-pregame-goalies';root.prepend(slot);loadFanGoaliePanel(d,slot);}}}
async function loadGameTimeline(id,feed){const root=$('bangerGameTimeline');if(!root||!bangerIsCurrentDetail(id,'bangerGameTimeline',root))return;try{const d=feed??await bangerGetPlayByPlay(id);if(!bangerIsCurrentDetail(id,'bangerGameTimeline',root))return;if(String(d.id)!==String(id))throw Error('Zdroj vrátil jiný zápas.');const native=document.body.classList.contains('fan-native');const names=new Map((d.rosterSpots||[]).map(p=>[p.playerId,[p.firstName?.default,p.lastName?.default].filter(Boolean).join(' ')]));const abbr=new Map([[d.awayTeam?.id,d.awayTeam?.abbrev],[d.homeTeam?.id,d.homeTeam?.abbrev]]);const timelineSeen=new Set();const penaltyGroups=new Map();const chosen=[];for(const e of d.plays||[]){if(!['goal','penalty','shot-on-goal','period-start','period-end'].includes(e.typeDescKey))continue;const v=e.details||{};const unique=e.eventId!=null?'id:'+e.eventId:e.sortOrder!=null?'sort:'+e.sortOrder:null;if(unique&&timelineSeen.has(unique))continue;if(unique)timelineSeen.add(unique);if(e.typeDescKey==='penalty'){const groupKey=JSON.stringify([e.periodDescriptor?.periodType,e.periodDescriptor?.number,e.timeInPeriod,v.eventOwnerTeamId,v.committedByPlayerId,String(v.descKey||'').toLowerCase()]);const existing=penaltyGroups.get(groupKey);if(existing){existing.__penaltyDurations.push(Number(v.duration)||0);continue;}const item={...e,details:{...v},__penaltyDurations:[Number(v.duration)||0]};penaltyGroups.set(groupKey,item);chosen.push(item)}else chosen.push(e)};const name=id=>names.get(id)||'Hráč neuveden';const periodType=e=>{const p=e.periodDescriptor||{};return p.periodType==='SO'?'SO':p.periodType==='OT'?'OT':p.periodType==='REG'?'REG':Number(p.number)>=5?'SO':Number(p.number)===4?'OT':'REG'};const periodLabel=e=>periodType(e)==='SO'?'Nájezdy':periodType(e)==='OT'?'Prodl.':(e.periodDescriptor?.number||'–')+'. tř.';const display=e=>{const v=e.details||{},type=e.typeDescKey,team=abbr.get(v.eventOwnerTeamId)||'';const shootout=periodType(e)==='SO';const periodEvent=type==='period-start'||type==='period-end';const goal=type==='goal';const penalty=type==='penalty';const shot=type==='shot-on-goal';const tone=goal?'#ffd16d':penalty?'#ff929b':periodEvent?'#5ce6ff':'#8fb4d0';let icon='',heading='',detail='';if(shootout&&(goal||shot)){icon=goal?'✅':'❌';heading=(goal?'Proměněný nájezd':'Neproměněný nájezd')+' · '+team;detail=name(v.scoringPlayerId||v.shootingPlayerId)}else if(goal){icon='🥅';heading='GÓL · '+team+' · '+name(v.scoringPlayerId);const assists=[v.assist1PlayerId,v.assist2PlayerId].filter(Boolean).map(name);detail=(assists.length?'Asistence: '+assists.join(', '):'Bez asistence')+(v.awayScore!=null?' · Stav '+v.awayScore+':'+v.homeScore:'');if(v.emptyNet===true||v.emptyNet===1||String(v.emptyNet).toLowerCase()==='true'||(/^[01][3-6][3-6][01]$/.test(String(e.situationCode||''))&&((v.eventOwnerTeamId===d.homeTeam?.id&&String(e.situationCode)[0]==='0')||(v.eventOwnerTeamId===d.awayTeam?.id&&String(e.situationCode)[3]==='0'))))detail+=' · Do prázdné branky'}else if(penalty){icon='⏱️';heading='Trest · '+team;const cz={'tripping':'podražení','interference':'bránění ve hře','hooking':'hákování','holding':'držení','slashing':'sekání','high-sticking':'vysoká hůl','roughing':'hrubost','cross-checking':'krosček','boarding':'naražení na hrazení','delay-of-game':'zdržování hry','too-many-men-on-the-ice':'příliš mnoho hráčů na ledě','minor':'menší trest','double-minor':'dvojitý menší trest','major':'vyšší trest','misconduct':'osobní trest','game-misconduct':'trest do konce utkání','fighting':'bitka','unsportsmanlike-conduct':'nesportovní chování','holding-the-stick':'držení hole','charging':'napadení','elbowing':'faul loktem','kneeing':'faul kolenem','spearing':'bodnutí špičkou hole','butt-ending':'úder koncem hole','checking-from-behind':'vražení zezadu','illegal-check-to-the-head':'nedovolený zásah do hlavy','bench-minor':'trest hráčské lavice'};detail=name(v.committedByPlayerId)+((e.__penaltyDurations||[Number(v.duration)||0]).some(Boolean)?' · '+(e.__penaltyDurations||[Number(v.duration)||0]).filter(Boolean).join(' + ')+' min':'')+(v.descKey?' · '+(cz[String(v.descKey).toLowerCase()]||v.descKey):'')}else if(shot){icon='🎯';heading=name(v.shootingPlayerId);detail='Střela na branku · '+team}else{icon='🕒';heading=type==='period-start'?'Začátek '+(shootout?'nájezdů':periodType(e)==='OT'?'prodloužení':'třetiny'):'Konec '+(shootout?'nájezdů':periodType(e)==='OT'?'prodloužení':'třetiny')}if(native){
 const kind=shootout&&(goal||shot)?(goal?'shootout-goal':'shootout-miss'):periodEvent?'period':type;
 const club=team&&/^[A-Z]{3}$/.test(team)?dashClubColor(team):'#477f9b';
 const score=goal&&!shootout&&Number.isSafeInteger(v.awayScore)&&Number.isSafeInteger(v.homeScore)&&v.awayScore>=0&&v.homeScore>=0?v.awayScore+' : '+v.homeScore:'';
 const label=shootout&&(goal||shot)?(goal?'NÁJEZD · GÓL':'NÁJEZD · BEZ GÓLU'):goal?'GÓL':penalty?'TREST':shot?'STŘELA':'';
 const title=goal&&!shootout?name(v.scoringPlayerId):shot&&!shootout?name(v.shootingPlayerId):heading;
 if(score)detail=detail.replace(' · Stav '+v.awayScore+':'+v.homeScore,'');
 if(shot&&!shootout)detail='Střela na branku';
 if(penalty&&!v.committedByPlayerId&&['too-many-men-on-the-ice','bench-minor'].includes(String(v.descKey||'').toLowerCase()))detail=detail.replace('Hráč neuveden','Trest hráčské lavice');
 return '<article class="native-timeline-event" data-event-kind="'+safe(kind)+'" style="--timeline-club:'+safe(club)+'"><div class="native-timeline-time"><small>'+safe(periodLabel(e))+'</small><b>'+safe(e.timeInPeriod||'–')+'</b></div><div class="native-timeline-content">'+(label?'<div class="native-timeline-label"><span>'+safe(label)+'</span>'+(team?'<span class="native-timeline-club">'+safe(team)+'</span>':'')+'</div>':'')+'<div class="native-timeline-title">'+safe(title)+'</div>'+(detail?'<div class="native-timeline-detail">'+safe(detail)+'</div>':'')+'</div>'+(score?'<strong class="native-timeline-score" aria-label="Skóre po gólu">'+safe(score)+'</strong>':'')+'</article>';
}const bg=goal?'linear-gradient(105deg,#423b2d,#132c44)':penalty?'linear-gradient(105deg,#342739,#102841)':periodEvent?'#10344c':'#0c2542';const pad=goal?'11px 9px':penalty?'9px 9px':shot?'6px 9px':'7px 9px';const titleSize=goal?'15px':shot?'13px':'14px';return '<div style="display:grid;grid-template-columns:51px minmax(0,1fr);gap:8px;align-items:center;border-left:'+(goal?'4':'3')+'px solid '+tone+';padding:'+pad+';margin:4px 0;background:'+bg+';border-radius:0 10px 10px 0"><div style="color:'+tone+';font-size:11px;line-height:1.35">'+safe(periodLabel(e))+'<div style="font-weight:800;font-size:14px;margin-top:2px">'+safe(e.timeInPeriod||'–')+'</div></div><div style="min-width:0"><div style="color:'+(goal?'#ffe4a1':'#f0f7ff')+';font-weight:'+(goal?'850':'700')+';font-size:'+titleSize+';line-height:1.35">'+icon+' '+safe(heading)+'</div>'+(detail?'<div style="color:#b5cce0;font-size:12px;margin-top:2px;line-height:1.35">'+safe(detail)+'</div>':'')+'</div></div>'};const regular=chosen.filter(e=>periodType(e)!=='SO');const shootouts=chosen.filter(e=>periodType(e)==='SO'&&(e.typeDescKey==='goal'||e.typeDescKey==='shot-on-goal'));const counts={goal:0,penalty:0,'shot-on-goal':0};for(const e of regular)if(counts[e.typeDescKey]!=null)counts[e.typeDescKey]+=e.typeDescKey==='penalty'?(e.__penaltyDurations?.length||1):1;const ordered=chosen.slice().reverse();const filters=native?[['all','Vše'],['goal','Góly'],['key','Góly + tresty'],['penalty','Tresty'],['shot','Střely']]:[['all','Vše'],['goal','🥅 Góly'],['key','🥅 Góly + tresty']];const selectEvents=mode=>ordered.filter(e=>mode==='all'||(mode==='goal'&&e.typeDescKey==='goal')||(mode==='key'&&['goal','penalty'].includes(e.typeDescKey))||(native&&mode==='penalty'&&e.typeDescKey==='penalty')||(native&&mode==='shot'&&e.typeDescKey==='shot-on-goal'&&periodType(e)!=='SO'));const renderEvents=rows=>{
 if(!rows.length)return '<p>Žádné odpovídající události.</p>';
 if(!native)return rows.slice(0,160).map(display).join('');
 const groups=new Map();
 for(const e of rows){const key=periodType(e)+':'+(e.periodDescriptor?.number??'');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(e)}
 return [...groups.values()].map(events=>{
  const first=events[0],n=first.periodDescriptor?.number,kind=periodType(first);
  const title=kind==='SO'?'Nájezdy':kind==='OT'?'Prodloužení'+(n>4?' '+(n-3):''):(n||'–')+'. třetina';
  const count=events.length===1?'1 událost':events.length<=4?events.length+' události':events.length+' událostí';
  return '<section class="native-timeline-period"><h4>'+safe(title)+'<small>'+safe(count)+'</small></h4>'+events.map(display).join('')+'</section>';
 }).join('');
};const teamA=d.awayTeam?.id,teamH=d.homeTeam?.id;const summaryPeriods=[1,2,3,4].map(n=>{const plays=regular.filter(e=>Number(e.periodDescriptor?.number)===n);if(!plays.length)return '';const stat=id=>({goals:plays.filter(e=>e.typeDescKey==='goal'&&e.details?.eventOwnerTeamId===id).length,shots:plays.filter(e=>(e.typeDescKey==='shot-on-goal'||e.typeDescKey==='goal')&&e.details?.eventOwnerTeamId===id).length,penalties:plays.filter(e=>e.typeDescKey==='penalty'&&e.details?.eventOwnerTeamId===id).length});const away=stat(teamA),home=stat(teamH);const awayName=d.awayTeam?.abbrev||'Hosté',homeName=d.homeTeam?.abbrev||'Domácí';let assessment='Vyrovnaný průběh podle dostupných střel na branku.';const diff=away.shots-home.shots;if(Math.abs(diff)>=4){assessment='Střelecky aktivnější byl tým '+(diff>0?awayName:homeName)+'.'}else if(away.shots+home.shots===0){assessment='Zatím nejsou dostupné údaje o střelách.'}if(away.goals!==home.goals)assessment+=' Více gólů v této části vstřelil tým '+(away.goals>home.goals?awayName:homeName)+'.';const ended=plays.some(e=>e.typeDescKey==='period-end');return '<details style="border:1px solid #356b8b;border-radius:13px;background:#0c2b46;margin:8px 0;overflow:hidden"><summary style="cursor:pointer;padding:12px 14px;color:#e8f7ff;font-weight:800">'+(n===4?'Prodloužení':n+'. třetina')+' · '+away.goals+':'+home.goals+' <span style="font-size:12px;color:#9fc7d9;font-weight:500">'+(ended?'Dokončeno':'Průběžně')+'</span></summary><div style="padding:0 14px 14px;color:#c5dbe8;font-size:13px;line-height:1.65"><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:4px 0 9px"><div><b>'+safe(awayName)+'</b><div>🎯 Střely: '+away.shots+'</div><div>⏱️ Tresty: '+away.penalties+'</div></div><div><b>'+safe(homeName)+'</b><div>🎯 Střely: '+home.shots+'</div><div>⏱️ Tresty: '+home.penalties+'</div></div></div><div>'+safe(assessment)+'</div></div></details>'}).filter(Boolean).join('');const summaries=summaryPeriods?'<details style="margin:8px 0 12px;border:1px solid #315e7b;border-radius:12px;background:#0c2943"><summary style="cursor:pointer;padding:12px 14px;color:#b9eaff;font-size:14px;font-weight:750">📊 Souhrny třetin <span style="font-size:12px;font-weight:400;color:#91adc3">· rozbalit</span></summary><div style="padding:0 10px 10px">'+summaryPeriods+'<div style="color:#8caabe;font-size:11px;margin-top:7px">Vyhodnocení podle dostupných událostí NHL.</div></div></details>':'';const mode=filters.some(([key])=>key===root.dataset.timelineFilter)?root.dataset.timelineFilter:'all';const stats=[['🥅',counts.goal,'Góly'],['🎯',counts['shot-on-goal']+counts.goal,'Střely'],['⏱️',counts.penalty,'Tresty']];root.innerHTML='<div class="timeline-stat-strip" style="display:flex;align-items:center;justify-content:space-around;gap:5px;flex-wrap:wrap;background:#0b2944;border:1px solid #315e7b;border-radius:11px;padding:9px 6px;margin:6px 0 10px">'+stats.map(([icon,num,label])=>'<span style="white-space:nowrap;color:#b9d8e9;font-size:12px">'+icon+' <b style="color:#fff;font-size:14px">'+num+'</b> '+(native?(label==='Góly'?nativeGoalCount(num).replace(/^\d+ /,''):label==='Střely'?(num===1?'střela':num>=2&&num<=4?'střely':'střel'):(num===1?'trest':num>=2&&num<=4?'tresty':'trestů')):label.toLowerCase())+'</span>').join('')+'</div>'+ '<div class="timeline-filter-grid" role="group" aria-label="Filtr časové osy" style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:10px 0 12px">'+filters.map(([id,label])=>'<button type="button" data-timeline-filter="'+id+'" aria-pressed="'+(mode===id)+'" style="cursor:pointer;min-width:0;min-height:40px;border:1px solid '+(mode===id?'#5ce6ff':'#397d9e')+';border-radius:10px;padding:7px 4px;color:#e7f8ff;background:'+(mode===id?'#145779':'#0d2945')+';font-size:12px;font-weight:700">'+(id==='key'?'Góly + tresty':label)+'</button>').join('')+'</div><h3 style="margin:18px 0 9px;color:#79e6f5;font-size:17px">⚡ Interaktivní časová osa zápasu</h3><div id="timelineFilteredEvents">'+renderEvents(selectEvents(mode))+'</div>'+summaries;root.onclick=ev=>{const btn=ev.target.closest('[data-timeline-filter]');if(!btn||!root.contains(btn))return;const selected=btn.dataset.timelineFilter;root.dataset.timelineFilter=selected;root.querySelectorAll('[data-timeline-filter]').forEach(el=>{const active=el.dataset.timelineFilter===selected;el.setAttribute('aria-pressed',String(active));el.style.background=active?'#145779':'#0d2945';el.style.borderColor=active?'#5ce6ff':'#397d9e'});const rows=selectEvents(selected);root.querySelector('#timelineFilteredEvents').innerHTML=renderEvents(rows)};}catch(e){if(bangerIsCurrentDetail(id,'bangerGameTimeline',root))root.textContent='Časovou osu se nepodařilo načíst: '+e.message}}
const bangerPlayByPlayInflight=new Map();
function bangerGetPlayByPlay(id){
 const key=String(id);
 if(bangerPlayByPlayInflight.has(key))return bangerPlayByPlayInflight.get(key);
 const request=(async()=>{
  const r=await fetch('https://xxwqeiuyislnoxsmjuul.supabase.co/functions/v1/nhl-feed?kind=playbyplay&id='+encodeURIComponent(key),{cache:'no-store',headers:{apikey:'sb_publishable_SfeHMIvUkYTuD3jCrWub8w_fPIY0B-G'},signal:typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function'?AbortSignal.timeout(12000):undefined});
  if(!r.ok)throw Error('HTTP '+r.status);
  return r.json();
 })();
 bangerPlayByPlayInflight.set(key,request);
 request.finally(()=>{if(bangerPlayByPlayInflight.get(key)===request)bangerPlayByPlayInflight.delete(key)}).catch(()=>{});
 return request;
}
let czTimer=null,czToken=0;
function startCzechCommentary(id,landing){czToken++;if(czTimer)clearInterval(czTimer);const token=czToken;let loading=false,lastSignature='',lastErrorTime=0,phase=landing.gameState;const load=async()=>{if(loading)return;loading=true;const root=$('commentaryFeed');if(!root||token!==czToken)return;try{const d=await bangerGetPlayByPlay(id);if(token!==czToken||!$('commentaryFeed'))return;if(!bangerIsCurrentDetail(id,'commentaryFeed',root)||String(d.id)!==String(id))return;
const arenaState=document.querySelector('#arenaBody .arena-state');
const arenaClock=document.querySelector('#arenaBody .arena-clock');
const arenaPeriod=document.querySelector('#arenaBody .arena-period');
const feedState=String(d.gameState||'');
const pregame=['FUT','PRE'].includes(phase);
const finished=['FINAL','OFF'].includes(feedState);
const live=['LIVE','CRIT'].includes(feedState);
if((pregame||['LIVE','CRIT'].includes(phase))&&(live||finished)){
 const score=document.querySelector('#arenaBody .arenanum');
 const awayScore=d.awayTeam?.score,homeScore=d.homeTeam?.score;
 if(score&&Number.isInteger(awayScore)&&awayScore>=0&&Number.isInteger(homeScore)&&homeScore>=0){
  score.textContent=awayScore+' : '+homeScore;
 }else if(pregame&&score)score.textContent=(awayScore??'–')+' : '+(homeScore??'–');
 const periodType=d.periodDescriptor?.periodType;
 if(arenaState){
  arenaState.classList.toggle('arena-state-live',live);
  arenaState.textContent=finished?(periodType==='OT'?'KONEC PO PRODLOUŽENÍ':periodType==='SO'?'KONEC PO NÁJEZDECH':'KONEC'):state(feedState);
 }
 if(finished){
  arenaPeriod?.remove();
  arenaClock?.remove();
 }else{
  const time=d.clock?.timeRemaining;
  if(arenaClock){
   const text=d.clock?.inIntermission?'Přestávka':typeof time==='string'&&/^\d{1,2}:\d{2}$/.test(time)?'⏱ '+time:'';
   if(text){arenaClock.textContent=text;arenaClock.hidden=false}
  }
  const period=d.periodDescriptor?.number;
  if(arenaPeriod&&Number.isInteger(period)&&period>0){
   arenaPeriod.textContent=periodType==='OT'?'Prodloužení':periodType==='SO'?'Nájezdy':period+'. třetina';
  }
 }
 const shotFact=document.querySelector('#arenaBody .ux-match-fact:nth-child(2)');
 const awayShots=d.awayTeam?.sog,homeShots=d.homeTeam?.sog;
 if(shotFact){
  shotFact.querySelector('small').textContent='STŘELY NA BRANKU';
  shotFact.querySelector('span').textContent=[d.awayTeam?.abbrev,d.homeTeam?.abbrev].filter(Boolean).join(' : ');
  if(Number.isInteger(awayShots)&&awayShots>=0&&Number.isInteger(homeShots)&&homeShots>=0){
   shotFact.querySelector('strong').textContent=awayShots+' : '+homeShots;
  }else if(pregame)shotFact.querySelector('strong').textContent='Zatím bez údajů';
 }
 if(pregame){
  $('arenaBody').querySelector('.match-pregame-center')?.remove();
  const actual=document.createElement('section');
  actual.id='actualGameGoalies';
  actual.setAttribute('aria-live','polite');
  $('matchTeamStats').before(actual);
  const periods=document.createElement('div');
  periods.id='matchPeriodScores';
  periods.innerHTML='<h3 class="periodscoretitle">Výsledky třetin</h3>'+matchPeriodScores(landing);
  actual.before(periods);
 }
 if(finished)showOfficialStars(landing,true);
 if(pregame||finished){
  const game={...landing,...d,summary:landing.summary};
  loadBoxscore(id,game);
  const goalies=$('actualGameGoalies');
  if(goalies)showActualGameGoalies(game,goalies);
 }
 styleNativeGameCenter(feedState);
 phase=feedState;
}
if(finished&&czTimer!==null){clearInterval(czTimer);czTimer=null}
if(finished)$('arenaBody').querySelector('.banger-update-hint').textContent='Data z ukončeného zápasu';
const signature=JSON.stringify([d.gameState,d.periodDescriptor,d.awayTeam?.score,d.homeTeam?.score,d.awayTeam?.sog,d.homeTeam?.sog,d.rosterSpots,d.plays]);const sameFeed=signature===lastSignature&&root.querySelector('.bv-panel');
const fullTeamNames={"ANA":"Anaheim Ducks","BOS":"Boston Bruins","BUF":"Buffalo Sabres","CAR":"Carolina Hurricanes","CBJ":"Columbus Blue Jackets","CGY":"Calgary Flames","CHI":"Chicago Blackhawks","COL":"Colorado Avalanche","DAL":"Dallas Stars","DET":"Detroit Red Wings","EDM":"Edmonton Oilers","FLA":"Florida Panthers","LAK":"Los Angeles Kings","LA":"Los Angeles Kings","MIN":"Minnesota Wild","MTL":"Montreal Canadiens","NJD":"New Jersey Devils","NSH":"Nashville Predators","NYI":"New York Islanders","NYR":"New York Rangers","OTT":"Ottawa Senators","PHI":"Philadelphia Flyers","PIT":"Pittsburgh Penguins","SEA":"Seattle Kraken","SJS":"San Jose Sharks","SJ":"San Jose Sharks","STL":"St. Louis Blues","TBL":"Tampa Bay Lightning","TB":"Tampa Bay Lightning","TOR":"Toronto Maple Leafs","UTA":"Utah Mammoth","UTAH":"Utah Mammoth","VAN":"Vancouver Canucks","VGK":"Vegas Golden Knights","WPG":"Winnipeg Jets","WSH":"Washington Capitals","WAS":"Washington Capitals"};const teamFull=t=>{const code=String(t?.abbrev||'').toUpperCase();const place=t?.placeName?.default||t?.placeName||'';const common=t?.commonName?.default||t?.commonName||'';const apiName=t?.name?.default||t?.name||'';return fullTeamNames[code]||String(apiName||[place,common].filter(Boolean).join(' ')||code||'Neznámý tým')};const rules=window.BangerCommentaryFacts;
const facts=rules.gameFacts(d,[teamFull(d.awayTeam),teamFull(d.homeTeam)]);
const playerName=facts.player;
const goalSnapshot={score:facts.scoreboard,text:facts.scoreText,goals:facts.regulation
 .filter(play=>play.typeDescKey==='goal')
 .map(play=>{const side=facts.shotSide(play);return {side,key:rules.goalKey(play,side),eventId:play.eventId}})
 .filter(goal=>goal.key)};
const publish=items=>document.dispatchEvent(new CustomEvent('banger:commentary',{detail:{id:String(id),items,goalSnapshot,summary:facts.summary,finished:facts.final,
 radioStats:{awayName:facts.teams[0],homeName:facts.teams[1],awayShots:facts.shots[0],homeShots:facts.shots[1],awayGoals:facts.scoreboard[0],homeGoals:facts.scoreboard[1]}}}));
if(sameFeed){publish(null);return}
loadGameTimeline(id,d);
const matchContext={maxDeficit:new Map(),goalStreakTeam:null,goalStreak:0,shots:[],lastPressureTeam:null,lastPressureTime:-99999,lastShotTeam:null,consecutiveShots:0,lastShotTime:-99999,lastShotPeriod:null,lastSequenceCall:-99999,recentPlays:[],phraseCounts:{},nameMentions:new Map(),lastPhysical:null,lastPossession:null,lastNarrativeTime:-99999,lastTempoTime:-99999,lastLateCallTime:-99999,lastQuietCallTime:-99999,lastPeriodSeen:null,periodAttempts:[],lastStatNoteAt:-99999,lastStatNoteTeam:null};const absTime=e=>{const p=e.periodDescriptor?.number||1,parts=String(e.timeInPeriod||'0:00').split(':').map(Number);return (p-1)*1200+(parts[0]||0)*60+(parts[1]||0)};const shotCz={wrist:'střelou zápěstím',slap:'příklepem',snap:'švihem',backhand:'bekhendem','tip-in':'tečí',tip:'tečí',deflected:'tečovanou střelou','wrap-around':'objetím branky',bat:'odpálením puku',poke:'šťouchnutím do puku'};const shotPhrase=v=>shotCz[String(v?.shotType||'').toLowerCase()]||'';const shotMetres=v=>{const x=Number(v?.xCoord),y=Number(v?.yCoord);if(v?.zoneCode!=='O'||v.xCoord==null||v.yCoord==null||!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>100||Math.abs(y)>43)return null;const m=Math.round(Math.hypot(89-Math.abs(x),y)*0.3048);return m>0&&m<=30?m:null};
// NHL rink coordinates: the attacking goal is on the sign of x in the offensive zone.
// Left/right below are from the shooter's perspective facing the attacking net.
// Boundaries are approximate, not an exact reconstruction of player movement.
const shotArea=v=>{const x=Number(v?.xCoord),y=Number(v?.yCoord);if(v?.zoneCode!=='O'||v.xCoord==null||v.yCoord==null||!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>100||Math.abs(y)>43||Math.abs(x)<25)return '';const ax=Math.abs(x),ay=Math.abs(y);const side=x*y>=0?'levé':'pravé';if(ay>=33)return 'od mantinelu na '+(side==='levé'?'levé':'pravé')+' straně útočného pásma';if(ax<=38)return 'od modré čáry'+(ay>=13?' na '+(side==='levé'?'levé':'pravé')+' straně':'');if(ax>=78&&ay<=12)return 'z předbrankového prostoru';if(ax>=57&&ax<=81&&ay>=13&&ay<=32)return 'z '+(side==='levé'?'levého':'pravého')+' kruhu';if(ay<=13&&ax>=45)return 'z prostoru mezi kruhy';if(ax>=80&&ay>12)return 'z ostrého úhlu na '+(side==='levé'?'levé':'pravé')+' straně';if(ax<57&&ay<=13)return 'z prostoru nad kruhy';return 'z '+(side==='levé'?'levé':'pravé')+' strany útočného pásma'};
const shotLocation=v=>{const area=shotArea(v);if(area)return ' '+area;const m=shotMetres(v);return m==null?'':' přibližně '+({1:'z jednoho metru',2:'ze dvou metrů',3:'ze tří metrů',4:'ze čtyř metrů',5:'z pěti metrů',6:'ze šesti metrů',7:'ze sedmi metrů',8:'z osmi metrů',9:'z devíti metrů',10:'z deseti metrů'}[m]||'ze '+m+' metrů')};
const shotDescription=v=>[shotPhrase(v),shotLocation(v).trim()].filter(Boolean).join(' ');const teamShort=t=>{const known={'Columbus Blue Jackets':'Columbusu','Buffalo Sabres':'Buffala','Dallas Stars':'Dallasu','Colorado Avalanche':'Colorada','New York Rangers':'New York Rangers','Toronto Maple Leafs':'Toronta','Boston Bruins':'Bostonu'};return known[t]||t};// Period summaries use NHL recorded events only, not inferred shots or score changes.
const periodStats=number=>{
 const plays=facts.regulation.filter(p=>p.periodDescriptor?.number===number);
 const toDate=facts.regulation.filter(p=>(p.periodDescriptor?.number||0)<=number);
 const away=facts.counts(plays,0),home=facts.counts(plays,1);
 return {away,home,totalAway:facts.counts(toDate,0).goals,totalHome:facts.counts(toDate,1).goals,awayName:facts.teams[0],homeName:facts.teams[1]};
};
const periodSummary=(number,part)=>{const q=periodStats(number),a=q.away,h=q.home,an=q.awayName,hn=q.homeName;const score=(part==='OT'?'Stav po prodloužení. ':'Stav po '+number+'. třetině. ')+an+' '+q.totalAway+', '+hn+' '+q.totalHome+'.';const attemptsA=a.shots+a.misses+a.blocks,attemptsH=h.shots+h.misses+h.blocks;const activity=attemptsA===attemptsH?'Oba týmy mají stejný počet střeleckých pokusů.':(attemptsA>attemptsH?an:hn)+' zaznamenali více střeleckých pokusů.';const line=s=>rules.amount(s.shots,'střela','střely','střel')+' na branku, '+rules.amount(s.goals,'gól','góly','gólů')+' a '+s.penalties+' vyloučení.';
return ' 📊 Přestávkové studio. '+score+' V právě skončené části. '+an+' '+line(a)+' '+hn+' '+line(h)+' '+activity+' Vyhraná buly. '+an+' '+a.faceoffs+', '+hn+' '+h.faceoffs+'.'};
const periodStatsHTML=(number,part)=>{const q=periodStats(number),a=q.away,h=q.home;const cell='padding:5px 7px;border-bottom:1px solid rgba(125,207,227,.14);text-align:center';const row=(label,x,y)=>'<tr><td style="padding:5px 7px;border-bottom:1px solid rgba(125,207,227,.14)">'+label+'</td><td style="'+cell+'">'+x+'</td><td style="'+cell+'">'+y+'</td></tr>';return '<details class="banger-period-stats"><summary><span class="banger-period-label">📊 '+(part==='OT'?'Prodloužení':number+'. třetina')+'</span><span class="banger-period-numbers"><span>🥅 Góly <b>'+a.goals+':'+h.goals+'</b></span><span>🏒 Střely <b>'+a.shots+':'+h.shots+'</b></span></span><span class="banger-period-expand">Rozbalit ▾</span></summary><div class="banger-period-stats-body"><table style="width:100%;font-size:12px;border-collapse:collapse;color:#e7f8ff"><thead><tr><th style="text-align:left">Ukazatel</th><th>'+safe(String(d.awayTeam?.abbrev||'Hosté'))+'</th><th>'+safe(String(d.homeTeam?.abbrev||'Domácí'))+'</th></tr></thead><tbody>'+row('Góly',a.goals,h.goals)+row('Střely na branku',a.shots,h.shots)+row('Nepřesné střely',a.misses,h.misses)+row('Zblokované pokusy týmu',a.blocks,h.blocks)+row('Vyhraná buly',a.faceoffs,h.faceoffs)+row('Vyloučení',a.penalties,h.penalties)+'</tbody></table><div style="margin-top:7px;font-size:12px;color:#a8d9e7">Stav po této části: '+q.totalAway+':'+q.totalHome+'</div></div></details>'};
let priorPlay=null,priorSituation=null,priorPeriod=null,shootoutComplete=false;
const goalTotals=new Map();
const items=facts.plays.map((e,index)=>{
 const v=e.details||{},type=e.typeDescKey,period=e.periodDescriptor?.number,part=e.periodDescriptor?.periodType;
 const samePeriod=period===priorPeriod;
 const previousPlay=samePeriod?priorPlay:null;
 if(!samePeriod)priorSituation=null;
 const currentSituation=rules.situation(e.situationCode);
 const strength=part!=='SO'&&currentSituation&&['faceoff','shot-on-goal','missed-shot','blocked-shot','hit','takeaway','giveaway'].includes(type)
    ? rules.strengthChange(priorSituation,currentSituation,facts.teams,part==='OT'&&d.gameType===2?3:5):'';
 if(part!=='SO' && currentSituation && !['penalty','stoppage','delayed-penalty','goal'].includes(type))priorSituation=currentSituation;
 else if(e.situationCode&&!currentSituation)priorSituation=null;
 priorPeriod=period;priorPlay=e;
 const owner=facts.side(v.eventOwnerTeamId);
 const attempt=['goal','shot-on-goal','missed-shot','blocked-shot'].includes(type);
 const teamIndex=attempt?facts.shotSide(e):owner;
 const team=facts.teams[teamIndex]||'';
 const who=playerName(v.scoringPlayerId||v.shootingPlayerId||v.committedByPlayerId||v.hittingPlayerId);
 const result=(msg,voiceType=type,priority=0,announce=true)=>({e,msg,index,voiceType,priority,announce});
 if(part==='SO'&&['goal','shot-on-goal','missed-shot','shootout-complete','period-end'].includes(type)){
    if(type==='period-end'||type==='shootout-complete'){
      if(shootoutComplete)return result('');
      shootoutComplete=true;
      return result('Série nájezdů je u konce.','period-end',85);
    }
    return result(rules.shootoutText(e,facts.player),type,type==='goal'?100:74);
 }
 const currentTime=absTime(e);const variants=(arr)=>{const key=type+':'+(arr.length);const count=matchContext.phraseCounts[key]||0;matchContext.phraseCounts[key]=count+1;return arr[(count+Math.abs(Number(e.eventId||e.sortOrder||0)))%arr.length]};const fullName=who||(team?'Hráč týmu '+team:'Střelec');const mentionCount=matchContext.nameMentions.get(who)||0;if(who)matchContext.nameMentions.set(who,mentionCount+1);const surname=who&&who.trim().includes(' ')?who.trim().split(/\s+/).slice(-1)[0]:who;const named=who&&['shot-on-goal','missed-shot'].includes(type)&&mentionCount>0&&mentionCount%3!==0?surname:fullName;
const preceding=matchContext.recentPlays.length?matchContext.recentPlays[matchContext.recentPlays.length-1]:null;
const precedingGap=preceding&&preceding.period===e.periodDescriptor?.number?currentTime-preceding.time:Infinity;
const quickRecovery=preceding&&precedingGap>=0&&precedingGap<=12&&preceding.type==='takeaway'&&team&&preceding.team===team;
const quickTurnover=preceding&&precedingGap>=0&&precedingGap<=12&&preceding.type==='giveaway'&&team&&preceding.team&&preceding.team!==team;
const contextualShot=(sentence)=>{if(previousPlay?.typeDescKey==='faceoff'&&e.timeInPeriod&&previousPlay.timeInPeriod===e.timeInPeriod&&teamIndex>=0&&(facts.playerSide(previousPlay.details?.winningPlayerId)===teamIndex||facts.side(previousPlay.details?.eventOwnerTeamId)===teamIndex))return 'Hned po vyhraném buly přichází střela. '+sentence;if(quickRecovery)return '⚡ Po zisku puku následuje střela. '+sentence;if(quickTurnover)return '⚡ Po soupeřově ztrátě puku přichází zakončení. '+sentence;return sentence};
const actor=playerName;let msg='';let note=null;const addNote=(priority,message)=>{if(!note||priority>note.priority)note={priority,message}};switch(type){
case'goal':{
const away=Number(v.awayScore),home=Number(v.homeScore);
const hasScore=v.awayScore!=null&&v.homeScore!=null&&Number.isFinite(away)&&Number.isFinite(home);
const isAway=String(v.eventOwnerTeamId)===String(d.awayTeam?.id);
const isHome=String(v.eventOwnerTeamId)===String(d.homeTeam?.id);
const period=e.periodDescriptor?.periodType||'';
msg=variants(['🥅 GÓL! '+named+' skóruje!','🥅 BRANKA! Prosazuje se '+named+'!','🥅 GÓL! Autorem branky je '+named+'!']);
if(hasScore&&(isAway||isHome)){
const beforeOwn=(isAway?away:home)-1,beforeOpp=isAway?home:away;
const afterOwn=isAway?away:home,afterOpp=isAway?home:away;
const oldLead=beforeOwn-beforeOpp,newLead=afterOwn-afterOpp;
const score=away+':'+home;
if(oldLead<0&&newLead<0)msg=variants(['🥅 GÓL! '+named+' snižuje na '+score+'.','🥅 BRANKA! '+named+' zmenšuje ztrátu svého týmu. Stav '+score+'.']);
else if(oldLead<0&&newLead===0)msg=variants(['🥅 GÓL! '+named+' vyrovnává na '+score+'!','🥅 JE VYROVNÁNO! '+named+' zařizuje stav '+score+'!']);
else if(oldLead===0&&newLead>0)msg=variants(['🥅 GÓL! '+named+' posílá svůj tým do vedení '+score+'!','🥅 BRANKA! '+named+' rozhoduje o průběžném vedení, stav '+score+'!']);
else if(oldLead>0&&newLead>0)msg=variants(['🥅 GÓL! '+named+' navyšuje vedení svého týmu na '+score+'.','🥅 BRANKA! '+named+' zvyšuje náskok, stav '+score+'.']);
else msg='🥅 GÓL! '+named+' mění skóre na '+score+'.';
const strength=String(v.strength||'').toLowerCase().trim();
const situation=String(e.situationCode||'');
// NHL play-by-play goal details: emptyNet is authoritative; do not infer from skater counts.
const emptyNetRaw=v.emptyNet??e.emptyNet??null;
const situationGoaliePattern=/^[01][3-6][3-6][01]$/.test(situation);
// NHL situationCode: away goalie, away skaters, home skaters, home goalie.
// A goal into an empty net is scored against the team whose goalie is absent.
const inferredEmptyNet=situationGoaliePattern&&(isHome?situation[0]==='0':isAway?situation[3]==='0':false);
const isEmptyNet=emptyNetRaw===true||emptyNetRaw===1||String(emptyNetRaw).toLowerCase()==='true'||(emptyNetRaw==null&&inferredEmptyNet);
let goalType='';
if(['pp','powerplay','power-play'].includes(strength))goalType='V PŘESILOVCE';
else if(['sh','shorthanded','short-handed'].includes(strength))goalType='V OSLABENÍ';
else if(['ev','even','even-strength'].includes(strength))goalType='PŘI VYROVNANÉM POČTU HRÁČŮ';
else if(/^[01][3-5][3-5][01]$/.test(situation)&&situation[0]==='1'&&situation[3]==='1'&&(isAway||isHome)){
const ownSkaters=Number(situation[isAway?1:2]),oppSkaters=Number(situation[isAway?2:1]);
goalType=ownSkaters>oppSkaters?'V PŘESILOVCE':ownSkaters<oppSkaters?'V OSLABENÍ':'PŘI VYROVNANÉM POČTU HRÁČŮ';
}
if(isEmptyNet){msg=msg.replace(/^🥅 (?:GÓL!|BRANKA!|JE VYROVNÁNO!)/,'🥅 GÓL DO PRÁZDNÉ BRANKY!');}else if(goalType)msg=msg.replace(/^🥅 (?:GÓL!|BRANKA!|JE VYROVNÁNO!)/,'🥅 GÓL '+goalType+'!');
if(period==='OT')msg+=' Prodloužení.';else if(e.periodDescriptor?.number===3&&currentTime>=3540&&hasScore&&Math.abs(away-home)===1&&oldLead<0&&newLead<0)msg+=' V poslední minutě základní hrací doby je rozdíl jediný gól!';
matchContext.latestScore={away,home};
}else if(hasScore){msg+=' Stav '+away+':'+home+'.';matchContext.latestScore={away,home}}
if(v.scoringPlayerId!=null&&who){const n=(goalTotals.get(String(v.scoringPlayerId))||0)+1;goalTotals.set(String(v.scoringPlayerId),n);if(n===3)msg+=' Hattrick! '+who+' dává svůj třetí gól v utkání.';}const goalShot=shotDescription(v);if(goalShot)msg+=' 🎯 Zakončení: '+goalShot+'.';const assists=[actor(v.assist1PlayerId),actor(v.assist2PlayerId)].filter(Boolean);if(assists.length)msg+=' 🏒 Asistence: '+assists.join(', ')+'.';
const preceding=matchContext.recentPlays.filter(p=>p.period===e.periodDescriptor?.number&&p.time<=currentTime&&currentTime-p.time<=8&&p.team===team);const priorShot=preceding.slice().reverse().find(p=>p.type==='shot-on-goal'||p.type==='missed-shot'||p.type==='blocked-shot');if(priorShot)msg+=' 📋 Krátce před gólem '+team+' zaznamenal '+(priorShot.type==='shot-on-goal'?'střelu na branku':priorShot.type==='missed-shot'?'nepřesnou střelu':'zblokovanou střelu')+(priorShot.player?' ('+priorShot.player+')':'')+'.';
break;}

case'shot-on-goal':{const goalie=actor(v.goalieInNetId),approach=shotDescription(v);const late=e.periodDescriptor?.number===3&&currentTime>=3480;const scores=matchContext.latestScore;const close=scores&&Math.abs(scores.away-scores.home)<=1;if(goalie)msg=approach?variants(['🧤 '+named+' zakončuje '+approach+', ale '+goalie+' zasahuje.','🏒 '+named+' pálí '+approach+', '+goalie+' zasahuje.','🧤 '+named+' zakončuje '+approach+', '+goalie+' střelu kryje.','🎯 '+named+' zakončuje '+approach+'. '+goalie+' zasahuje.']):variants(['🧤 '+goalie+' kryje střelu hráče '+named+'.','🏒 '+named+' střílí na branku, '+goalie+' zasahuje.','🎯 '+named+' prověřuje brankáře '+goalie+'.']);else msg=approach?'🎯 '+named+' zakončuje '+approach+' na branku.':'🏒 '+named+' střílí na branku.';msg=contextualShot(msg);if(goalie&&late&&close&&currentTime-matchContext.lastLateCallTime>=95){addNote(6,' ⏱️ Závěr třetí třetiny, rozdíl ve skóre je nejvýše jeden gól.');matchContext.lastLateCallTime=currentTime;}break;}
case'missed-shot':{
const area=shotLocation(v).trim(),kind=String(v.shotType||'').toLowerCase();
if(['tip-in','tip','deflected'].includes(kind)){
 msg=variants(['🏒 '+named+' tečuje kotouč'+(area?' '+area:'')+', ale branku míjí.','↗️ Teč hráče '+named+(area?' '+area:'')+' končí mimo branku.']);
}else{
 const approach=shotDescription(v);
 msg=approach?variants(['↗️ '+named+' zakončuje '+approach+', ale branku míjí.','🎯 '+named+' střílí '+approach+', kotouč však míří mimo.','🏒 '+named+' vypálil '+approach+', ale branku netrefuje.']):variants(['🎯 '+named+' míří mimo branku.','🏒 '+named+' netrefuje branku.','↗️ '+named+' zakončuje mimo tyče.']);
}const miss=rules.miss(v);if(miss&&v.reason!=='wide-of-net')msg=(who?who+' zakončuje. ':'')+miss;msg=contextualShot(msg);break;}
case'blocked-shot':{const shooter=actor(v.shootingPlayerId),blocker=actor(v.blockingPlayerId);msg=blocker&&shooter?variants(['🛡️ '+blocker+' blokuje střelu hráče '+shooter+'.','🛡️ '+shooter+' vypálil, jeho pokus však zastavil '+blocker+'.','🧱 '+blocker+' se postavil do cesty střele hráče '+shooter+'.','🏒 '+shooter+' se pokusil zakončit, ale '+blocker+' jeho střelu zablokoval.','🛡️ Střelecký pokus hráče '+shooter+' končí na bloku, který zaznamenal '+blocker+'.']):blocker?'🛡️ Střelu blokuje '+blocker+'.':shooter?'🧱 Zblokovaná střela. Střílel '+shooter+'.':'🧱 Zblokovaný střelecký pokus.';break;}
case'penalty':{const penalized=actor(v.committedByPlayerId)||actor(v.playerId)||who;const minutes=Number(v.duration);const penaltyCz={'tripping':'podražení','hooking':'hákování','holding':'držení','high-sticking':'hra vysokou holí','high sticking':'hra vysokou holí','slashing':'sekání','interference':'bránění ve hře','cross-checking':'krosček','cross checking':'krosček','roughing':'hrubost','boarding':'naražení na hrazení','charging':'napadení','elbowing':'úder loktem','kneeing':'faul kolenem','delay-of-game':'zdržování hry','delay of game':'zdržování hry','too-many-men':'příliš mnoho hráčů na ledě','too many men':'příliš mnoho hráčů na ledě','unsportsmanlike-conduct':'nesportovní chování','unsportsmanlike conduct':'nesportovní chování','holding-the-stick':'držení hole','holding the stick':'držení hole','spearing':'bodnutí špičkou hole','butt-ending':'úder koncem hole','fighting':'bitka','misconduct':'osobní trest','game-misconduct':'trest do konce utkání','checking-from-behind':'vražení zezadu','checking-to-the-head':'zásah do hlavy','illegal-check-to-the-head':'nedovolený zásah do hlavy','instigator':'vyvolání bitky','diving':'filmovaný pád','embellishment':'přifilmování pádu','abuse-of-officials':'napadání rozhodčích'};const rawReason=typeof v.descKey==='string'?v.descKey.toLowerCase().replace(/_/g,'-').trim():'';const reason=penaltyCz[rawReason]||'';msg='🚨 Vyloučení týmu '+team+(penalized?' — '+penalized:'')+'.'+(Number.isFinite(minutes)&&minutes>0?' Trest '+minutes+' min.':'')+(reason?' Důvod: '+reason+'.':'');break;}
case'faceoff':msg=rules.faceoff(e,facts);break;
case'stoppage':msg=rules.stoppage(v);break;
case'delayed-penalty':msg='Rozhodčí signalizují odložený trest.';break;
case'hit':{const hitter=actor(v.hittingPlayerId),hittee=actor(v.hitteePlayerId);msg=hitter&&hittee?variants(['💥 '+hitter+' dohrává osobní souboj s '+hittee+'.','💥 '+hitter+' zastavuje '+hittee+' tvrdým bodyčekem.','🏒 '+hitter+' zastavuje '+hittee+' bodyčekem.','💥 '+hitter+' dohrává bodyčekem hráče '+hittee+'.']):hitter?'💥 Bodyček si připisuje '+hitter+'.':'💥 Hráči týmu '+team+' si připisují bodyček.';break;}
case'giveaway':{const p=actor(v.playerId)||actor(v.committedByPlayerId)||team;msg=variants(['⚠️ '+p+' ztrácí puk.','⚠️ Ztráta puku: '+p+'.','🏒 '+p+' přichází o kotouč.','⚠️ Ztrátu kotouče zaznamenává '+p+'.']);break;}
case'takeaway':{const p=actor(v.playerId)||team;msg=variants(['🏒 '+p+' získává puk.','🏒 Kotouč získává '+p+'.','🏒 '+p+' získává kotouč pro svůj tým.','⚡ Úspěšné odebrání puku, postaral se o něj '+p+'.']);break;}
case'period-start':msg=part==='SO'?'Začínají nájezdy.':part==='OT'?'Začíná prodloužení.':({1:'Začíná první třetina.',2:'Začíná druhá třetina.',3:'Začíná třetí třetina.'}[period]||'Hra začíná.');break;
case'period-end':{const p=e.periodDescriptor?.periodType,number=e.periodDescriptor?.number;msg=p==='OT'?'⏸️ Prodloužení končí.':number===3?'⏱️ Třetí třetina je u konce!':'⏸️ Siréna! '+(number||'Další')+'. třetina je za námi.';if(number&&p!=='SO')msg+=periodSummary(number,p);break;}
case'game-end':msg='Zápas skončil.'+(facts.final&&facts.scoreText?' '+facts.scoreText:'');break}
// COMMENTATOR 2.1: strictly factual links between nearby recorded events.
const periodNo=e.periodDescriptor?.number||1;
// Reset short-window counters on a new period; never mix unrelated periods.
if(matchContext.lastPeriodSeen!==periodNo){
 matchContext.lastPeriodSeen=periodNo;
 matchContext.shots=[];matchContext.periodAttempts=[];
 matchContext.lastPressureTeam=null;matchContext.lastPressureTime=-99999;
 matchContext.lastShotTeam=null;matchContext.consecutiveShots=0;
 matchContext.lastPhysical=null;matchContext.lastTempoTime=-99999;
 matchContext.lastQuietCallTime=-99999;
}
// COMMENTATOR 3.6: relate recorded events, not inferred passes or possession.
if(type==='hit'&&team){
 const prev=matchContext.lastPhysical;
 if(prev&&prev.period===periodNo&&currentTime>=prev.time&&currentTime-prev.time<=45&&prev.team!==team){
  addNote(2,' 💥 Na ledě přituhuje. Bodyčeky v krátkém sledu rozdávají oba týmy.');
 }
 matchContext.lastPhysical={period:periodNo,time:currentTime,team};
}

if(type==='goal'||type==='period-start'||type==='period-end'){matchContext.lastShotTeam=null;matchContext.consecutiveShots=0;matchContext.lastShotPeriod=null}
if(['shot-on-goal','missed-shot','blocked-shot'].includes(type)&&team&&e.timeInPeriod){
const period=e.periodDescriptor?.number||1;
const sameRun=matchContext.lastShotTeam===team&&matchContext.lastShotPeriod===period&&currentTime-matchContext.lastShotTime<=95&&currentTime>=matchContext.lastShotTime;
matchContext.consecutiveShots=sameRun?matchContext.consecutiveShots+1:1;
matchContext.lastShotTeam=team;matchContext.lastShotTime=currentTime;matchContext.lastShotPeriod=period;
if(matchContext.consecutiveShots===3&&currentTime-matchContext.lastSequenceCall>=240&&currentTime-matchContext.lastStatNoteAt>=180){addNote(3,' 🏒 '+teamShort(team)+' má třetí střelecký pokus v nepřerušené sérii zaznamenaných střel.');matchContext.lastSequenceCall=currentTime;matchContext.lastStatNoteAt=currentTime}
}
// Dynamic pace: counts only observed NHL events, with a per-period time window.
if(['shot-on-goal','missed-shot','blocked-shot'].includes(type)&&team&&e.timeInPeriod){
 const windowStart=currentTime-120;
 matchContext.periodAttempts=matchContext.periodAttempts.filter(p=>p.period===periodNo&&p.time>=windowStart&&p.time<=currentTime);
 matchContext.periodAttempts.push({time:currentTime,team,period:periodNo});
 const own=matchContext.periodAttempts.filter(p=>p.team===team).length;
 const other=matchContext.periodAttempts.length-own;
 if(own>=4&&own>=other+2&&currentTime-matchContext.lastStatNoteAt>=300&&currentTime-matchContext.lastTempoTime>=150){
  addNote(5,' 📈 '+team+' má v posledních dvou minutách více střeleckých pokusů ('+own+':'+other+').');
  matchContext.lastTempoTime=currentTime;matchContext.lastStatNoteAt=currentTime;matchContext.lastStatNoteTeam=team;
 }
 const score=matchContext.latestScore;
 const close=score&&Math.abs(score.away-score.home)<=1;
 const timeInPeriod=currentTime-(periodNo-1)*1200;
 if(periodNo===3&&timeInPeriod>=1080&&close&&currentTime-matchContext.lastLateCallTime>=95){
  addNote(6,' ⏱️ Závěr třetí třetiny: rozdíl je nejvýše jeden gól.');
  matchContext.lastLateCallTime=currentTime;
 }
}
if(['shot-on-goal','missed-shot'].includes(type)&&team&&e.timeInPeriod){matchContext.shots.push({team,time:currentTime,period:periodNo});matchContext.shots=matchContext.shots.filter(x=>x.period===periodNo&&x.time>=currentTime-300);const own=matchContext.shots.filter(x=>x.team===team).length,other=matchContext.shots.length-own;if(own>=5&&own>=other+3&&(matchContext.lastPressureTeam!==team||currentTime-matchContext.lastPressureTime>=300)&&currentTime-matchContext.lastStatNoteAt>=300){addNote(4,' 📈 Střelecká převaha v posledních pěti minutách: '+teamShort(team)+' '+own+':'+other+' na nezblokované pokusy.');matchContext.lastPressureTeam=team;matchContext.lastPressureTime=currentTime;matchContext.lastStatNoteAt=currentTime;matchContext.lastStatNoteTeam=team}}
if(note&&msg)msg+=note.message;if(strength)msg=strength+(msg?' '+msg:'');if(['shot-on-goal','missed-shot','blocked-shot','takeaway','giveaway','faceoff','hit','penalty'].includes(type)){matchContext.recentPlays.push({type,team,period:e.periodDescriptor?.number,time:currentTime,player:actor(v.shootingPlayerId)||actor(v.playerId)||''});if(matchContext.recentPlays.length>25)matchContext.recentPlays.shift()}const priority=strength?75:({goal:100,'game-end':95,'period-end':85,'period-start':80,penalty:74,'delayed-penalty':70,stoppage:35,'shot-on-goal':50,'missed-shot':26,'blocked-shot':25,faceoff:32}[type]??15);
 const notableFaceoff=type!=='faceoff'||strength||e.timeInPeriod==='00:00'||(previousPlay?.typeDescKey==='stoppage'&&Boolean(rules.stoppage(previousPlay.details||{})));
 const majorChance=type==='shot-on-goal'&&v.zoneCode==='O'&&v.xCoord!=null&&v.yCoord!=null&&Math.abs(v.xCoord)>=75&&Math.abs(v.xCoord)<=91&&Math.abs(v.yCoord)<=12;
 return result(msg,type,Math.max(priority,note?.priority>=4||majorChance?62:0),Boolean(notableFaceoff));
}).filter(x=>x.msg);
if(facts.final&&!items.some(item=>item.e.typeDescKey==='game-end')){
 items.push({e:{typeDescKey:'game-end',periodDescriptor:d.periodDescriptor},msg:['Utkání skončilo.',facts.scoreText].filter(Boolean).join(' '),index:facts.plays.length,voiceType:'game-end',priority:95,announce:true});
}
const important=new Set(['goal','penalty','delayed-penalty','period-start','period-end','game-end']);
const visible=items.slice().reverse();
const goalsCount=visible.filter(({e})=>e.typeDescKey==='goal'&&!facts.shootout(e)).length;root.innerHTML='<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:0 0 10px"><span style="font-weight:750;color:#e8f7ff">🎙️ Živý komentář</span><small style="color:#87b5c9">'+visible.length+' momentů · '+goalsCount+' gólů · '+new Date().toLocaleTimeString('cs-CZ')+'</small></div>'+(visible.length?visible.map(({e,msg})=>{const kind=e.typeDescKey;const major=important.has(kind);const goal=kind==='goal';const shootout=facts.shootout(e);const decisive=goal&&/VYROVNÁNO|OBRAT|ROZHODUJÍCÍ GÓL|jde do vedení/.test(msg);const penalty=kind==='penalty',shot=['shot-on-goal','missed-shot','blocked-shot'].includes(kind),hit=kind==='hit';const tone=goal?'#ffce69':penalty?'#ff9b9b':shot?'#79d8ff':hit?'#d5b2ff':major?'#6be8fa':'#75a9c0';const bg=goal?'linear-gradient(110deg,rgba(118,77,15,.44),rgba(35,57,69,.64))':penalty?'linear-gradient(110deg,rgba(108,37,55,.30),rgba(9,36,57,.40))':major?'rgba(21,93,115,.19)':'rgba(9,36,57,.40)';const label=kind==='goal'?(shootout?'NÁJEZD':decisive?'🔥 KLÍČOVÝ GÓL':'🥅 GÓL'):kind==='penalty'?'VYLOUČENÍ':kind==='period-start'?'ZAČÁTEK':kind==='period-end'?(e.periodDescriptor?.periodType==='OT'?'KONEC PRODLOUŽENÍ':shootout?'KONEC NÁJEZDŮ':'KONEC TŘETINY'):kind==='game-end'?'KONEC ZÁPASU':'';const goalDebug=goal&&new URLSearchParams(location.search).has('debugGoals')?'<div style="font-size:11px;color:#b7d8e8;margin-top:8px;overflow-wrap:anywhere">NHL diagnostika: emptyNet='+safe(String(e.details?.emptyNet??e.emptyNet??'neuvedeno'))+' · situationCode='+safe(String(e.situationCode??'neuvedeno'))+' · strength='+safe(String(e.details?.strength??'neuvedeno'))+' · eventId='+safe(String(e.eventId??'neuvedeno'))+'</div>':'';const focusButton=goal&&e.eventId!=null?'<button type="button" class="banger-goal-focus" data-goal-id="'+safe(String(e.eventId))+'" style="margin-top:8px;padding:6px 10px;border:1px solid #7dcfe3;border-radius:8px;background:#163f54;color:#d6faff;font-size:12px">🎯 Ukázat gól na mapě</button>':'';const period=e.periodDescriptor?.number;const periodType=e.periodDescriptor?.periodType;const periodLabel=periodType==='OT'?'PRODL.':periodType==='SO'?'NÁJEZDY':period?period+'. tř.':'ZÁPAS';return '<div style="display:grid;grid-template-columns:55px minmax(0,1fr);gap:9px;padding:'+(goal?'12':major?'12':'8')+'px 10px;margin:0 0 '+(goal?'10':'5')+'px;background:'+bg+';border:1px solid '+(goal?'rgba(255,206,105,.45)':'rgba(120,200,235,.10)')+';border-left:'+(goal?'5':'3')+'px solid '+tone+';border-radius:11px;'+(goal?'box-shadow:0 4px 18px rgba(0,0,0,.16);':'')+'"><div style="display:flex;flex-direction:column;gap:3px;align-items:flex-start"><small style="font-size:10px;color:#89b4c7">'+safe(periodLabel)+'</small><strong style="font-size:12px;color:'+tone+'">'+safe(e.timeInPeriod||'—')+'</strong></div><div style="min-width:0">'+(label?'<div style="font-size:10px;letter-spacing:.07em;font-weight:800;color:'+tone+';margin-bottom:3px">'+label+'</div>':'')+'<div style="font-size:'+(goal?'15':major?'14':'13')+'px;font-weight:'+(goal?'750':'400')+';line-height:1.42;color:#e7f4ff">'+(goal?safe(msg.split(' 🎯 ')[0].split(' 🏒 Asistence:')[0]):kind==='period-end'&&period?safe(msg.split(' 📊 ')[0]):safe(msg))+'</div>'+(goal&&msg.includes(' 🎯 ')?'<div style="font-size:13px;font-weight:500;line-height:1.45;color:#e8d59f;margin-top:6px">🎯 '+safe(msg.split(' 🎯 ')[1].split(' 🏒 Asistence:')[0].split(' 📋 ')[0])+'</div>':'')+(goal&&msg.includes(' 🏒 Asistence:')?'<div style="font-size:12px;font-weight:500;line-height:1.5;color:#b7d5e5;margin-top:7px">🏒 Asistence: '+safe(msg.split(' 🏒 Asistence:')[1].split(' 📋 ')[0])+'</div>':'')+(goal&&msg.includes(' 📋 ')?'<div style="font-size:12px;font-weight:400;line-height:1.5;color:#9ec5d6;margin-top:5px">📋 '+safe(msg.split(' 📋 ')[1])+'</div>':'')+goalDebug+focusButton+(kind==='period-end'&&period&&!shootout?periodStatsHTML(period,periodType):'')+'</div></div>'}).join(''):'<p>Čekáme na události NHL.</p>');const speech=items.filter(item=>item.announce).map(({e,msg,index,voiceType,priority})=>{
 const goalKey=rules.goalKey(e,facts.shotSide(e));
 const period=e.periodDescriptor?.number;
 const id=goalKey?'goal:'+goalKey:e.eventId!=null?period+':'+e.eventId:e.sortOrder!=null?period+':order:'+e.sortOrder:voiceType==='game-end'?'game-end':undefined;
 return {id,order:index,period,time:e.timeInPeriod,type:voiceType,text:msg,priority,goalKey};
});
publish(speech);lastSignature=signature;
const reports=rules.officialReports(d);
if(reports.length){
 const sources=document.createElement('details'),heading=document.createElement('summary'),links=document.createElement('ul');
 heading.textContent='Oficiální zápisy NHL';sources.append(heading,links);
 for(const report of reports){
  const row=document.createElement('li'),link=document.createElement('a');
  link.href=report.href;link.textContent=report.label;link.target='_blank';link.rel='noopener noreferrer';
  row.append(link);links.append(row);
 }
 root.append(sources);
}
window.bangerRenderShotMap?.(d,root);
const mapSection=root.querySelector('.banger-shotmap');
if(mapSection){
 const fold=document.createElement('details');fold.className='banger-map-fold';
 const heading=document.createElement('summary');heading.textContent='🎯 Mapa střel · rozbalit';fold.appendChild(heading);
 mapSection.querySelector('h4')?.remove();fold.appendChild(mapSection);
 const voicePanel=root.querySelector('.bv-panel');
 if(voicePanel)voicePanel.after(fold);else root.prepend(fold);
 fold.addEventListener('toggle',()=>{heading.textContent=fold.open?'🎯 Mapa střel · sbalit':'🎯 Mapa střel · rozbalit'});
}
root.querySelectorAll('.banger-goal-focus').forEach(btn=>btn.addEventListener('click',()=>(function(){const fold=root.querySelector('.banger-map-fold');if(fold)fold.open=true;root.querySelector('.banger-shotmap')?.bangerFocusGoal?.(btn.dataset.goalId)})()))}catch(err){if(token===czToken&&$('commentaryFeed')&&!lastSignature){$('commentaryFeed').textContent='Komentář není dostupný: '+err.message;}else if(Date.now()-lastErrorTime>60000){console.warn('Aktualizace komentáře se nezdařila:',err);lastErrorTime=Date.now()}}finally{loading=false}};const btn=$('commentaryRefresh');if(btn)btn.onclick=load;load();if(!['FINAL','OFF'].includes(phase))czTimer=setInterval(()=>{if(token!==czToken||!$('commentaryFeed')){clearInterval(czTimer);return}if(!document.hidden)load()},8000)}

async function loadBoxscore(id,landing=null,refresh=false){const root=$('boxscoreContent');if(!root||!bangerIsCurrentDetail(id,'boxscoreContent',root))return;try{const d=await get('https://api-web.nhle.com/v1/gamecenter/'+id+'/boxscore');if(!bangerIsCurrentDetail(id,'boxscoreContent',root))return;if(String(d?.id)!==String(id))throw Error('Zdroj vrátil jiný zápas.');const actualRoot=$('actualLineups');if(actualRoot && String(d.id)===String(id)){const active=d.gameState==='LIVE'||d.gameState==='CRIT'||d.gameState==='OFF'||d.gameState==='FINAL';const group=(key,heading)=>{const t=d.playerByGameStats?.[key]||{};const name=p=>{const n=p.name||p.fullName;return typeof n==='string'?n:n?.default||[p.firstName?.default,p.lastName?.default].filter(Boolean).join(' ')||'Neznámý hráč'};const render=(players)=>Array.isArray(players)&&players.length?'<ul class="actual-lineup-list">'+players.map(p=>'<li>'+safe(name(p))+(p.sweaterNumber?' <small>#'+safe(p.sweaterNumber)+'</small>':'')+'</li>').join('')+'</ul>':'<p>Údaje zatím nejsou dostupné.</p>';const forwards=t.forwards||[],defense=t.defense||[],goalies=t.goalies||[];return '<section class="actual-lineup-team"><h4>'+safe(heading)+' · '+safe(d[key]?.abbrev||'')+'</h4><h5>Útočníci</h5>'+render(forwards)+'<h5>Obránci</h5>'+render(defense)+'<h5>Brankáři</h5>'+render(goalies)+'</section>'};const rosterHtml='<p class="actual-lineup-note">'+(active?'Hráči uvedení v oficiálním zápisu NHL. Seznam nemusí odpovídat přesným kombinacím útoků a obranných dvojic.':'Před zápasem nemusí být oficiální sestava potvrzená. Uvedení hráči nemusí nastoupit.')+'</p><div class="actual-lineup-grid">'+group('awayTeam','Hosté')+group('homeTeam','Domácí')+'</div>';window.BangerGameLineups.attach(actualRoot,d,rosterHtml,bangerGetPlayByPlay);}else if(actualRoot){actualRoot.textContent='Soupiska NHL není dostupná.'} const ps=d.playerByGameStats||{},teams=[['awayTeam','Hosté'],['homeTeam','Domácí']];const val=(p,...keys)=>{for(const k of keys){if(p?.[k]!==null&&p?.[k]!==undefined)return p[k]}return null};const label=p=>{const n=p.name||p.fullName;return typeof n==='string'?n:(n?.default||[p.firstName?.default,p.lastName?.default].filter(Boolean).join(' ')||'Hráč')};const fmt=v=>v==null?'—':String(v);const statFmt=(k,v)=>{if(v==null)return '—';if(k==='faceoffWinningPctg'){const n=Number(v);return Number.isFinite(n)?(n<=1?n*100:n).toLocaleString('cs-CZ',{maximumFractionDigits:1})+' %':'—'}if(k==='savePctg'){const n=Number(v);return Number.isFinite(n)?(n<=1?n*100:n).toLocaleString('cs-CZ',{maximumFractionDigits:1})+' %':'—'}return fmt(v)};const skaterCols=[['goals','G'],['assists','A'],['points','B'],['sog','Střely'],['hits','Hity'],['blockedShots','Bloky'],['plusMinus','+/-'],['pim','TM'],['powerPlayGoals','G PP'],['faceoffWinningPctg','Buly %'],['takeaways','Zisky'],['giveaways','Ztráty'],['shifts','Střídání'],['toi','Čas']];const goalieCols=[['decision','Výsledek'],['saves','Zákroky'],['shotsAgainst','Střely'],['goalsAgainst','G proti'],['savePctg','SV%'],['toi','Čas']];const field=(p,k)=>k==='blockedShots'?val(p,'blockedShots','blockedShotAttempts'):k==='faceoffWinningPctg'?val(p,'faceoffWinningPctg','faceoffPctg'):k==='savePctg'?val(p,'savePctg','savePercentage'):k==='sog'?val(p,'sog','shots'):val(p,k);const table=(arr,goalie)=>{const groups=goalie?[['basic','Základní',goalieCols.slice(0,3)],['performance','Výkon',goalieCols.slice(3)]]:[['basic','Základní',skaterCols.slice(0,4)],['physical','Fyzická hra',skaterCols.slice(4,8)],['special','Speciální',skaterCols.slice(8,12)],['time','Herní čas',skaterCols.slice(12)]];return '<div class="banger-stat-widget">'+('<div class="banger-stat-tabs" role="group" aria-label="Kategorie statistik">'+groups.map(([id,name],i)=>'<button type="button" class="banger-stat-tab'+(i===0?' is-active':'')+'" data-stat-tab="'+id+'" aria-pressed="'+(i===0?'true':'false')+'">'+name+'</button>').join('')+'</div>')+groups.map(([id,name,cols],i)=>'<div class="banger-stat-panel'+(i===0?' is-active':'')+'" data-stat-panel="'+id+'"><div class="boxscroll"><table class="boxtable"><thead><tr><th>Hráč</th>'+cols.map(c=>'<th class="banger-sort-head" data-sort-key="'+safe(c[0])+'" title="Seřadit podle: '+safe(c[1])+'">'+safe(c[1])+' ↕</th>').join('')+'</tr></thead><tbody>'+arr.map(p=>'<tr'+(!goalie&&(Number(field(p,'points'))||0)>0?' class="banger-point-row"':'')+'><td>'+safe(label(p))+'</td>'+cols.map(([k])=>'<td data-sort-value="'+safe(field(p,k)??'')+'">'+safe(goalie&&k==='savePctg'&&!(Number(field(p,'shotsAgainst'))>0)?'—':statFmt(k,field(p,k)))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div></div>').join('')+'</div>'};const topPlayers=arr=>{const ranked=arr.filter(p=>Number(field(p,'points'))>0||Number(field(p,'sog'))>0).sort((a,b)=>(Number(field(b,'points'))||0)-(Number(field(a,'points'))||0)||(Number(field(b,'goals'))||0)-(Number(field(a,'goals'))||0)||(Number(field(b,'sog'))||0)-(Number(field(a,'sog'))||0)).slice(0,3);return ranked.length?'<div class="banger-top-players"><div class="banger-mini-title">⭐ Nejvýraznější hráči</div>'+ranked.map((p,i)=>'<div class="banger-top-player"><span class="banger-top-rank">'+(i+1)+'.</span><strong>'+safe(label(p))+'</strong><span>'+safe(statFmt('points',field(p,'points')))+' B · '+safe(statFmt('goals',field(p,'goals')))+' G · '+safe(statFmt('sog',field(p,'sog')))+' střel</span></div>').join('')+'</div>':''};
const goalieCards=arr=>arr.length?'<div class="banger-goalie-cards">'+arr.map(p=>{const saves=Number(field(p,'saves')),against=Number(field(p,'shotsAgainst')),pct=field(p,'savePctg');const percent=!(against>0)?'—':(pct===undefined||pct===null||pct==='')?(Number.isFinite(saves)&&Number.isFinite(against)&&against>0?(saves/against*100).toLocaleString('cs-CZ',{maximumFractionDigits:1})+' %':'—'):statFmt('savePctg',pct);return '<div class="banger-goalie-card'+(against>0||String(field(p,'toi')||'')!=='00:00'&&String(field(p,'toi')||'')!=='0'&&!!field(p,'toi')?' is-playing':' is-bench')+'"><div class="banger-goalie-name">🥅 '+safe(label(p))+'</div><div class="banger-goalie-metrics"><span><b>'+safe(statFmt('saves',field(p,'saves')))+'</b><small>Zákroky</small></span><span><b>'+safe(percent)+'</b><small>Úspěšnost</small></span><span><b>'+safe(statFmt('toi',field(p,'toi')))+'</b><small>Čas</small></span></div></div>'}).join('')+'</div>':'';
const players={};const parts=teams.map(([key,title])=>{const t=ps[key]||{},skaters=['forwards','defense'].flatMap(k=>Array.isArray(t[k])?t[k]:[]),goalies=Array.isArray(t.goalies)?t.goalies:[];players[key]={skaters,goalies};return '<section class="boxsection" data-box-team-panel="'+(key==='awayTeam'?0:1)+'"'+(key==='homeTeam'?' hidden':'')+'><h3>'+title+' · '+safe(d[key]?.abbrev||'')+'</h3>'+(skaters.length?topPlayers(skaters)+'<h4>Hráči v poli</h4>'+table(skaters,false):'<p>Individuální statistiky hráčů zatím nejsou dostupné.</p>')+(goalies.length?'<h4>Brankáři</h4>'+goalieCards(goalies)+'<details class="banger-goalie-details"><summary>Podrobné statistiky brankářů</summary>'+table(goalies,true)+'</details>':'')+'</section>'}).join('');const sums=teams.map(([key])=>{const arr=players[key].skaters;const sum=k=>arr.reduce((n,p)=>n+(Number(field(p,k))||0),0);return {hits:sum('hits'),blocks:sum('blockedShots'),pim:sum('pim'),takeaways:sum('takeaways'),giveaways:sum('giveaways'),shots:val(d[key],'sog','shotsOnGoal')??sum('sog')}});const line=(label,a,b)=>{const av=Number(a),bv=Number(b),valid=Number.isFinite(av)&&Number.isFinite(bv),total=valid?Math.max(1,av+bv):1;const ap=valid?Math.round(Math.max(0,av)/total*100):50,bp=valid?Math.round(Math.max(0,bv)/total*100):50;return '<div class="statcompare"><div class="statcompare-head"><strong>'+safe(fmt(a))+'</strong><span>'+safe(label)+'</span><strong>'+safe(fmt(b))+'</strong></div><div class="statcompare-track"><div class="statcompare-away" style="width:'+ap+'%"></div><div class="statcompare-home" style="width:'+bp+'%"></div></div></div>'};const havePlayers=players.awayTeam.skaters.length+players.homeTeam.skaters.length>0;const teamStats=havePlayers?'<div class="statcompare-teams"><span>'+safe(d.awayTeam?.abbrev||'Hosté')+'</span><span>POROVNÁNÍ TÝMŮ</span><span>'+safe(d.homeTeam?.abbrev||'Domácí')+'</span></div>'+[['Střely na branku','shots'],['Hity','hits'],['Zblokované střely','blocks'],['Trestné minuty','pim'],['Zisky puku','takeaways'],['Ztráty puku','giveaways']].map(([label,k])=>line(label,sums[0][k],sums[1][k])).join('')+'<small style="color:#8ba9c5">Součty z individuálních statistik hráčů.</small>':'';const displayName=n=>{if(typeof n==='string')return n;if(!n||typeof n!=='object')return '';return n.default||[n.firstName?.default||n.firstName,n.lastName?.default||n.lastName].filter(x=>typeof x==='string').join(' ')||''};const penaltyNamesCz={'hooking':'hákování','tripping':'podražení','holding':'držení','holding-the-stick':'držení hole','high-sticking':'hra vysokou holí','slashing':'sekání','interference':'bránění ve hře','cross-checking':'krosček','roughing':'hrubost','boarding':'naražení na hrazení','charging':'napadení','elbowing':'úder loktem','kneeing':'faul kolenem','delay-of-game':'zdržování hry','too-many-men':'příliš mnoho hráčů na ledě','unsportsmanlike-conduct':'nesportovní chování','spearing':'bodnutí špičkou hole','butt-ending':'úder koncem hole','fighting':'bitka','misconduct':'osobní trest','game-misconduct':'trest do konce utkání','checking-from-behind':'vražení zezadu','checking-to-the-head':'zásah do hlavy','illegal-check-to-the-head':'nedovolený zásah do hlavy','instigator':'vyvolání bitky','diving':'filmovaný pád','embellishment':'přifilmování pádu','abuse-of-officials':'napadání rozhodčích','interference-on-the-goalkeeper':'bránění brankáři','goalie-interference':'bránění brankáři','closing-hand-on-puck':'sevření puku v ruce','throwing-the-puck':'vyhození puku','throwing-equipment':'hození výstroje','illegal-equipment':'nedovolená výstroj','bench-minor':'trest hráčské lavice','match-penalty':'trest ve hře','penalty-shot':'trestné střílení','unsportsmanlike':'nesportovní chování','holding-the-stick':'držení hole'};
const translatePenaltyReason=value=>{const raw=displayName(value).trim();const key=raw.toLowerCase().replace(/[_\s]+/g,'-').replace(/[^a-z-]/g,'').replace(/-+/g,'-').replace(/^-|-$/g,'');return penaltyNamesCz[key]||raw||'Vyloučení'};
const penaltyPeriods=landing?.summary?.penalties||[];const penalties=penaltyPeriods.map((period,i)=>{const arr=period.penalties||[];const kind=period.periodDescriptor?.periodType;const title=kind==='OT'?'Prodloužení':kind==='SO'?'Nájezdy':(period.periodDescriptor?.number||i+1)+'. třetina';return '<section class="periodgoals"><h4 class="periodtitle">'+safe(title)+' <span>'+arr.length+' vyloučení</span></h4>'+(arr.length?arr.map(x=>{const player=displayName(x.committedByPlayer)||displayName(x.playerName)||displayName(x.name)||'Hráč neuveden';const reason=translatePenaltyReason(x.descKey||x.type);return '<div class="event"><small>'+safe(x.timeInPeriod||'—')+' · '+safe(displayName(x.teamAbbrev)||x.teamAbbrev||'')+'</small><div>'+safe(player)+' · '+safe(reason)+' · '+safe(x.duration??'—')+' min</div></div>'}).join(''):'<p class="nogols">Bez vyloučení</p>')+'</section>'}).join('');if($('matchTeamStats')){$('matchTeamStats').dataset.available=String(Boolean(teamStats));$('matchTeamStats').innerHTML=teamStats||'<p>Další týmové statistiky zatím nejsou dostupné.</p>';}$('boxscoreContent').innerHTML=(parts?'<div class="banger-team-switch" role="group" aria-label="Vybrat tým">'+teams.map(([key],i)=>'<button type="button" data-box-team="'+i+'" class="'+(i===0?'is-active':'')+'">'+safe(d[key]?.abbrev||(i===0?'Hosté':'Domácí'))+'</button>').join('')+'</div>':'')+parts+(Object.keys(ps).length===0?'<p>Soupisky a individuální statistiky zatím NHL pro tento zápas neposkytuje.</p>':'');if($('matchPenalties'))$('matchPenalties').innerHTML=penalties||'<p>Vyloučení pro tento zápas nejsou dostupná.</p>'}catch(e){if(!bangerIsCurrentDetail(id,'boxscoreContent',root))return;if($('actualLineups')?.textContent.includes('Načítám soupisky'))$('actualLineups').textContent='Soupiska NHL není dostupná.';if($('boxscoreContent'))$('boxscoreContent').textContent='Statistiky zápasu se nepodařilo načíst: '+e.message;if($('matchPenalties'))$('matchPenalties').textContent='Vyloučení se nepodařilo načíst.'}}
/* BANGER boxscore: team switching and sortable columns */
document.addEventListener('click',function(e){
 const root=e.target.closest('#boxscoreContent');if(!root)return;
 const team=e.target.closest('[data-box-team]');
 if(team){const n=team.dataset.boxTeam;root.querySelectorAll('[data-box-team]').forEach(b=>{const active=b.dataset.boxTeam===n;b.classList.toggle('is-active',active);b.setAttribute('aria-pressed',String(active))});root.querySelectorAll('[data-box-team-panel]').forEach(p=>p.hidden=p.dataset.boxTeamPanel!==n);return}
 const th=e.target.closest('.boxtable thead th');if(!th)return;
 const table=th.closest('table'),tbody=table?.tBodies[0];if(!tbody)return;
 const index=Array.from(th.parentElement.children).indexOf(th);
 const asc=th.dataset.sortDirection!=='asc'&&th.dataset.sortDirection==='desc';
 table.querySelectorAll('thead th').forEach(h=>{if(h!==th){h.removeAttribute('data-sort-direction');h.removeAttribute('aria-sort')}});
 const direction=asc?'asc':'desc';th.dataset.sortDirection=direction;th.setAttribute('aria-sort',asc?'ascending':'descending');
 const parse=(value)=>{const v=value.trim().replace(/\s/g,'').replace(',','.').replace('%','');if(/^\d+:\d+$/.test(v)){const [m,sec]=v.split(':').map(Number);return m*60+sec}return v==='—'||v===''?null:Number(v)};
 const rows=Array.from(tbody.rows).map((row,i)=>({row,i,text:row.cells[index]?.textContent||''}));
 rows.sort((a,b)=>{const x=parse(a.text),y=parse(b.text);let cmp;if(index===0)cmp=a.text.localeCompare(b.text,'cs');else if(x===null&&y===null)cmp=0;else if(x===null)cmp=1;else if(y===null)cmp=-1;else cmp=x-y;return (index===0?(asc?1:-1):(asc?1:-1))*cmp||a.i-b.i});
 rows.forEach(({row})=>tbody.appendChild(row));
});
function initMatchTabs(){const root=$('arenaBody');if(!root)return;const tabs=[...root.querySelectorAll('[data-match-tab]')],panes=[...root.querySelectorAll('[data-match-pane]')],toggle=root.querySelector('#matchMoreToggle'),menu=root.querySelector('#matchMoreMenu');const closeMenu=()=>{if(menu)menu.classList.add('hidden');if(toggle)toggle.setAttribute('aria-expanded','false')};if(toggle&&menu)toggle.onclick=()=>{const open=menu.classList.toggle('hidden')===false;toggle.setAttribute('aria-expanded',String(open))};tabs.forEach(t=>t.onclick=()=>{const selected=t.dataset.matchTab;tabs.forEach(x=>{const active=x.dataset.matchTab===selected;x.classList.toggle('active',active);x.setAttribute('aria-selected',String(active))});panes.forEach(p=>p.classList.toggle('hidden',p.dataset.matchPane!==selected));if(toggle)toggle.classList.toggle('active',['commentary','players','penalties'].includes(selected));closeMenu()})}
function closeArena(fromHistory=false){if(bangerVideoRefresh){bangerVideoRefresh.stop();bangerVideoRefresh=null;}resetOfficialStars();document.dispatchEvent(new Event('banger:commentary-stop'));fromHistory=fromHistory===true;bangerDetailNavigation.close(fromHistory);++bangerDetailRequestId;bangerActiveDetailGameId=null;++czToken;if(czTimer){clearInterval(czTimer);czTimer=null;}$('liveArena').classList.add('hidden');document.body.classList.remove('ux-arena-open');document.body.style.overflow=''}$('liveArena').onclick=e=>{if(e.target===$('liveArena'))closeArena()};document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('liveArena').classList.contains('hidden'))closeArena()});
return Object.freeze({detail,closeArena,loadLineupProjection,get activeGameId(){return bangerActiveDetailGameId;}});
}
