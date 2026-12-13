/* BANGER 10E: explicit report host contract for presentation and existing data access.
 * The classic host remains the only production caller until the fan integration is verified.
 */
(function(global){
let closeActiveAnalysis;
async function open(id,opener,host){
 if(!host?.app||typeof host.get!=='function'||typeof host.teamApi!=='function')throw Error('Missing analyst host dependencies');
 const {app,get,teamApi}=host;
 const analystStarted=performance.now();const analystTimings={};const markAnalyst=(name)=>{analystTimings[name]=Math.round(performance.now()-analystStarted)};
 closeActiveAnalysis?.(false);
 const {root,card,reportContent,close,shell}=BangerAnalystDialogView.open({
  app,opener,onClose:()=>{closeActiveAnalysis=null}
 });
 closeActiveAnalysis=close;
 const clean=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const fmt=n=>Number(n).toLocaleString('cs-CZ',{maximumFractionDigits:2,minimumFractionDigits:2});
 const pct=n=>Math.round(n*100)+' %';
 const timeout=(promise,ms)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('Časový limit '+ms+' ms')),ms))]);
 const safe=async(fn,ms)=>{try{return {ok:true,data:await timeout(Promise.resolve().then(fn),ms)}}catch(e){return {ok:false,error:String(e.message||e)}}};
 const status={game:'čeká',stand:'čeká',form:'čeká',goalies:'čeká'};
 const state=(key,ok)=>{status[key]=ok?'načteno':'nedostupné'};
 const timingRows=()=>'<p class="analysis-small"><b>Naměřené časy v tomto zařízení:</b></p>'+Object.entries(analystTimings).map(([name,ms])=>'<p class="analysis-small">'+clean(name)+': <b>'+((ms/1000).toFixed(2))+' s</b></p>').join('');
 const diagnostics=()=>'<details class="analyst-fold"><summary>🔎 Diagnostika dat <small>Stav jednotlivých zdrojů</small></summary><div class="analyst-fold-body">'+Object.entries(status).map(([k,v])=>'<p>'+({game:'Detail zápasu',stand:'Sezónní tabulka',form:'Poslední zápasy',goalies:'Brankáři'}[k])+': <b>'+clean(v)+'</b></p>').join('')+'<div id="analyst-timing-detail">'+timingRows()+'</div></div></details>';
 const [dr,sr]=await Promise.all([safe(()=>get('https://api-web.nhle.com/v1/gamecenter/'+encodeURIComponent(id)+'/landing'),6500),safe(()=>teamApi('standings',''),6500)]);
 if(!root.isConnected)return;
 markAnalyst('NHL zápas + tabulka');state('game',dr.ok);state('stand',sr.ok);
 if(!dr.ok){reportContent.innerHTML=shell()+'<section class="analysis-section"><h3>Detail zápasu není dostupný</h3><p>Načítání zápasu selhalo. Ostatní části aplikace zůstávají funkční.</p><button class="btn analyst-retry" type="button">Zkusit znovu</button></section>'+diagnostics();card.querySelector('.analyst-retry').onclick=()=>{close(false);open(id,opener,host)};return}
 const d=dr.data,away=d.awayTeam||{},home=d.homeTeam||{},ac=away.abbrev||'?',hc=home.abbrev||'?',day=d.gameDate||new Date().toISOString().slice(0,10);
 const rows=Array.isArray(sr.data?.standings)?sr.data.standings:[];
 const find=code=>rows.find(x=>(x.teamAbbrev?.default||x.teamAbbrev)===code);
 const ar=find(ac),hr=find(hc),gp=x=>Number(x?.gamesPlayed)||0;
 const avg=(x,k)=>gp(x)>0&&Number.isFinite(Number(x[k]))?Number(x[k])/gp(x):null;
 const af=avg(ar,'goalFor'),aa=avg(ar,'goalAgainst'),hf=avg(hr,'goalFor'),ha=avg(hr,'goalAgainst');
 const ap=gp(ar)>0?Number(ar.points||0)/(2*gp(ar)):null,hp=gp(hr)>0?Number(hr.points||0)/(2*gp(hr)):null;
 const valid=[af,aa,hf,ha,ap,hp].every(Number.isFinite);
 const title=shell()+'<div class="analysis-match"><span>'+clean(ac)+'</span><b>VS</b><span>'+clean(hc)+'</span></div><p class="analysis-small">Zápas: '+clean(day)+' · '+(d.gameState==='FUT'||d.gameState==='PRE'?'Předzápasový rozbor':'Sezónní model – nevyhodnocuje živé skóre')+'</p>';
 function baseReport(){
  if(!valid)return title+'<section class="analysis-section"><h3>Chybí sezónní data</h3><p>Nemáme ověřené statistiky obou týmů, proto nezobrazujeme odhady výsledku.</p></section>'+diagnostics()+'<details class="analyst-extras-drawer"><summary>📚 Další statistiky a rozbory <small id="analyst-extras-state">Načítám další údaje…</small></summary><div class="analyst-extras-drawer-body"><div id="analyst-extras"><p>Načítám doplňkové údaje…</p></div></div></details>';
  const ax=Math.max(.4,Math.min(6,(af+ha)/2)),hx=Math.max(.4,Math.min(6,(hf+aa)/2));
  const pois=(n,l)=>{let fact=1;for(let k=2;k<=n;k++)fact*=k;return Math.exp(-l)*Math.pow(l,n)/fact};
  let aw=0,hw=0,tie=0,over=0;const scores=[];
  for(let i=0;i<=15;i++)for(let j=0;j<=15;j++){const p=pois(i,ax)*pois(j,hx);if(i>j)aw+=p;else if(j>i)hw+=p;else tie+=p;if(i+j>=6)over+=p;scores.push({i,j,p})}
  scores.sort((x,y)=>y.p-x.p);
  const totalProb=(min,max)=>scores.reduce((sum,s)=>sum+(s.i+s.j>=min&&s.i+s.j<=max?s.p:0),0);
  const bothScore=scores.reduce((sum,s)=>sum+(s.i>0&&s.j>0?s.p:0),0);
  const scoreList=scores.slice(0,5).map(s=>'<div class="analyst-score-row"><b>'+s.i+' : '+s.j+'</b><div class="analyst-score-track"><i style="width:'+Math.min(100,s.p*1000)+'%"></i></div><span>'+pct(s.p)+'</span></div>').join('');
  const scenarioPanel='<details class="analyst-fold"><summary>🎯 Scénáře zápasu <small>Podrobný model</small></summary><div class="analyst-fold-body"><p><b>5 nejčastějších výsledků po 60 minutách</b> · hosté : domácí</p>'+scoreList+'<div class="analyst-mini-grid"><div><small>0–4 góly</small><strong>'+pct(totalProb(0,4))+'</strong></div><div><small>5–6 gólů</small><strong>'+pct(totalProb(5,6))+'</strong></div><div><small>7+ gólů</small><strong>'+pct(totalProb(7,30))+'</strong></div></div><p>Oba týmy skórují: <b>'+pct(bothScore)+'</b></p><p class="analysis-small">Nezávislý Poissonův model bez prodloužení, domácí výhody a brankářských korekcí. Nejde o kalibrovanou předpověď.</p></div></details>';

  return title+'<section class="analysis-summary"><h3>Rychlý závěr</h3><p>'+(Math.abs(aw-hw)<.1?'Sezónní gólové profily ukazují na vyrovnané utkání.':'Sezónní gólový profil mírně zvýhodňuje '+clean(aw>hw?ac:hc)+'.')+' Výsledek mohou výrazně ovlivnit brankáři a speciální týmy, které model nehodnotí.</p></section><div class="analysis-prob"><div><span>'+clean(ac)+'</span><strong>'+pct(aw)+'</strong></div><div><span>REMÍZA PO 60 MIN</span><strong>'+pct(tie)+'</strong></div><div><span>'+clean(hc)+'</span><strong>'+pct(hw)+'</strong></div></div><div class="analysis-meter"><i style="width:'+Math.round(aw*100)+'%"></i><i style="width:'+Math.round(tie*100)+'%"></i><i style="width:'+Math.round(hw*100)+'%"></i></div><p class="analysis-small">Experimentální Poissonův model, nikoli kalibrovaná předpověď. Nezahrnuje prodloužení.</p><div class="analysis-grid"><div>Gólový průměr modelu<strong>'+fmt(ax)+' : '+fmt(hx)+'</strong><span class="analysis-small">Hosté : domácí; nejde o xG</span></div><div>Sezónní bodová úspěšnost<strong>'+pct(ap)+' : '+pct(hp)+'</strong><span class="analysis-small">Hosté : domácí</span></div><div>Model 6+ gólů<strong>'+pct(over)+'</strong></div><div>Nejčastější skóre<strong>'+scores[0].i+' : '+scores[0].j+'</strong><span class="analysis-small">'+pct(scores[0].p)+' modelové četnosti</span></div></div>'+scenarioPanel+'<details class="analyst-fold"><summary>📊 Srovnání útoku a obrany</summary><div class="analyst-fold-body"><p>'+clean(ac)+': '+fmt(af)+' vstřelených, '+fmt(aa)+' inkasovaných gólů na zápas.</p><p>'+clean(hc)+': '+fmt(hf)+' vstřelených, '+fmt(ha)+' inkasovaných gólů na zápas.</p></div></details>'+diagnostics()+'<details class="analyst-extras-drawer"><summary>📚 Další statistiky a rozbory <small id="analyst-extras-state">Načítám další údaje…</small></summary><div class="analyst-extras-drawer-body"><div id="analyst-extras"><p class="analysis-small">Doplňuji formu a brankáře na pozadí…</p></div></div></details><p class="analysis-small">Zdroj: NHL a datové rozhraní aplikace. Model používá pouze sezónní góly, bez neověřených úprav.</p>';
 }
 reportContent.innerHTML=baseReport();markAnalyst('Základní rozbor zobrazen');
 // Optional data must never delay the primary report.
 const season=String(d.season||'20262027');
 const schedule=async code=>{
  const url='https://api-web.nhle.com/v1/club-schedule-season/'+encodeURIComponent(code)+'/'+encodeURIComponent(season);
  try{
   const data=await get(url);
   if(Array.isArray(data?.games))return data.games;
  }catch(e){}
  const response=await fetch(url);if(!response.ok)throw Error('Rozpis '+response.status);
  const data=await response.json();if(!Array.isArray(data.games))throw Error('Neplatný rozpis');return data.games;
 };
 const schedules=await Promise.all([safe(()=>schedule(ac),4500),safe(()=>schedule(hc),4500)]);
 if(!root.isConnected)return;
 markAnalyst('Rozpisy týmů');
 const completed=(games,code)=>games.filter(g=>g.gameDate<day&&['OFF','FINAL'].includes(g.gameState)&&g.homeTeam?.score!=null&&g.awayTeam?.score!=null&&(g.homeTeam?.abbrev===code||g.awayTeam?.abbrev===code)).sort((a,b)=>b.gameDate.localeCompare(a.gameDate));
 const unique=games=>Array.from(new Map(games.filter(g=>g.id).map(g=>[String(g.id),g])).values());
 let ga=schedules[0].ok?completed(schedules[0].data,ac):[],gh=schedules[1].ok?completed(schedules[1].data,hc):[];
 // Start verified last-game boxscores as soon as schedules identify them.
 // A later history fallback can change the last game, so validate IDs before reusing.
 const goalieBoxCache=new Map();
 const fetchGoalieBox=gid=>{
  if(!gid)return Promise.resolve({ok:false});
  const key=String(gid);
  if(!goalieBoxCache.has(key))goalieBoxCache.set(key,safe(()=>get('https://api-web.nhle.com/v1/gamecenter/'+encodeURIComponent(key)+'/boxscore'),3500));
  return goalieBoxCache.get(key);
 };
 [ga[0]?.id,gh[0]?.id].filter(Boolean).forEach(gid=>{fetchGoalieBox(gid);});
 // Expand history only when season schedules are missing or insufficient.
 // Bound network requests and keep any successfully retrieved partial results.
 const needsHistory=()=>ga.length<5||gh.length<5;
 if(needsHistory()){
  const fetched=[];
  for(let batch=0;batch<4;batch++){
   if(!root.isConnected)break;
   const dates=Array.from({length:4},(_,i)=>{const dt=new Date(day+'T12:00:00Z');dt.setUTCDate(dt.getUTCDate()-1-batch*4-i);return dt.toISOString().slice(0,10)});
   const part=await Promise.all(dates.map(date=>safe(()=>get('https://api-web.nhle.com/v1/score/'+date),2200)));
   for(let i=0;i<part.length;i++)if(part[i].ok&&Array.isArray(part[i].data?.games))fetched.push(...part[i].data.games.map(g=>({...g,gameDate:g.gameDate||dates[i]})));
   ga=completed(unique([...ga,...fetched]),ac);
   gh=completed(unique([...gh,...fetched]),hc);
   const awayGames=ga.filter(g=>g.awayTeam?.abbrev===ac).length;
   const homeGames=gh.filter(g=>g.homeTeam?.abbrev===hc).length;
   const headToHead=ga.some(g=>g.awayTeam?.abbrev===hc||g.homeTeam?.abbrev===hc);
   if(ga.length>=5&&gh.length>=5)break;
   if(schedules[0].ok&&schedules[1].ok&&ga.length>=5&&gh.length>=5)break;
  }
 }
 if(!root.isConnected)return;
 markAnalyst('Dohledání posledních zápasů');
 const recent=(games,code)=>{const list=games.slice(0,5);if(list.length<3)return null;let wins=0,scored=0,allowed=0;for(const g of list){const own=g.homeTeam.abbrev===code?g.homeTeam:g.awayTeam,opp=g.homeTeam.abbrev===code?g.awayTeam:g.homeTeam;scored+=Number(own.score);allowed+=Number(opp.score);if(Number(own.score)>Number(opp.score))wins++}return {wins,n:list.length,scored:scored/list.length,allowed:allowed/list.length,last:list[0].gameDate}};
 const fa=recent(ga,ac),fh=recent(gh,hc);
 state('form',!!(fa&&fh));
 const venue=(games,code,homeSide)=>{const list=games.filter(g=>(homeSide?g.homeTeam:g.awayTeam).abbrev===code).slice(0,12);if(!list.length)return null;const wins=list.filter(g=>Number((homeSide?g.homeTeam:g.awayTeam).score)>Number((homeSide?g.awayTeam:g.homeTeam).score)).length;return wins+'/'+list.length+' výher ('+list.length+' zápasů)'+(list.length<3?' · malý vzorek':'')};
 let h2h=unique([...ga,...gh]).filter(g=>[g.awayTeam?.abbrev,g.homeTeam?.abbrev].includes(ac)&&[g.awayTeam?.abbrev,g.homeTeam?.abbrev].includes(hc)).sort((a,b)=>b.gameDate.localeCompare(a.gameDate)).slice(0,10);

 let extra='<details class="analyst-fold"><summary>📈 Forma posledních zápasů</summary><div class="analyst-fold-body">'+[ [ac,fa],[hc,fh] ].map(([code,f])=>'<p><b>'+clean(code)+':</b> '+(f?f.wins+'/'+f.n+' výher · '+fmt(f.scored)+' vstřelených a '+fmt(f.allowed)+' inkasovaných gólů/zápas · naposledy '+clean(f.last):'Nedostatečná nebo nedostupná data')+'</p>').join('')+'<p class="analysis-small">Forma se zobrazuje samostatně a nemění hlavní model.</p></div></details>';
 const restDays=f=>f?.last?Math.round((Date.parse(day)-Date.parse(f.last))/86400000):null;
 const recentTiles=(games,code)=>games.slice(0,5).map(g=>{
  const own=g.homeTeam.abbrev===code?g.homeTeam:g.awayTeam,opp=g.homeTeam.abbrev===code?g.awayTeam:g.homeTeam;
  const win=Number(own.score)>Number(opp.score);
  return '<div class="analyst-form-tile '+(win?'is-win':'is-loss')+'" title="'+clean(g.gameDate)+'"><b>'+clean(win?'V':'P')+'</b><small>'+Number(own.score)+':'+Number(opp.score)+'</small></div>';
 }).join('');
 extra+='<details class="analyst-fold"><summary>📅 Zátěž a průběh formy <small>Posledních 5 utkání</small></summary><div class="analyst-fold-body">'+[[ac,ga,fa],[hc,gh,fh]].map(([code,games,f])=>'<div class="analyst-form-team"><b>'+clean(code)+'</b><span>'+recentTiles(games,code)+'</span><p class="analysis-small">'+(f?'Poslední zápas: '+clean(f.last)+' · '+restDays(f)+' kalendářních dní do analyzovaného utkání':'Nejsou dostupné alespoň 3 předchozí výsledky')+'</p></div>').join('')+'<p class="analysis-small">V = výhra, P = prohra; skóre vždy z pohledu daného týmu. Počet dní není ověřený fyzický odpočinek a nezahrnuje cestování. Případné výhry po prodloužení se počítají jako výhry podle konečného skóre.</p></div></details>';
 const trend=(games,code)=>{
  const list=games.slice(0,5);
  if(list.length<3)return null;
  const results=list.map(g=>{const own=g.homeTeam.abbrev===code?g.homeTeam:g.awayTeam,opp=g.homeTeam.abbrev===code?g.awayTeam:g.homeTeam;return Number(own.score)-Number(opp.score)});
  const total=results.reduce((sum,n)=>sum+n,0);
  const firstSign=Math.sign(results[0]);let streakCount=0;for(const n of results){if(Math.sign(n)!==firstSign)break;streakCount++}const streak={sign:firstSign,count:streakCount};
  return {count:list.length,diff:total,perGame:total/list.length,streak:streak.count,streakWin:streak.sign>0};
 };
 const ta=trend(ga,ac),th=trend(gh,hc);
 const trendLine=(t,code)=>'<div class="analyst-trend-row"><b>'+clean(code)+'</b>'+(t?'<strong class="'+(t.diff>=0?'analyst-trend-plus':'analyst-trend-minus')+'">'+(t.diff>0?'+':'')+t.diff+'</strong><span>'+fmt(t.perGame)+' gólu / zápas · série '+t.streak+' '+(t.streakWin?'výher':'porážek')+'</span>':'<span>Pro výpočet nejsou dostupné alespoň 3 výsledky.</span>')+'</div>';
 extra+='<details class="analyst-fold"><summary>📉 Gólový trend a série <small>Posledních max. 5 zápasů</small></summary><div class="analyst-fold-body"><p class="analysis-small">Gólový rozdíl = vstřelené minus inkasované góly v dostupném vzorku.</p>'+trendLine(ta,ac)+trendLine(th,hc)+'<p class="analysis-small">Jde o popis minulých výsledků, nikoli o další pravděpodobnostní model. Výsledky po prodloužení se posuzují podle konečného skóre.</p></div></details>';
 const workload=(games)=>{
  if(!games.length)return null;
  const last=games[0].gameDate;
  const daysBefore=Math.round((Date.parse(day)-Date.parse(last))/86400000);
  if(!Number.isFinite(daysBefore)||daysBefore<1)return null;
  const windowStart=Date.parse(day)-7*86400000;
  const week=games.filter(g=>Date.parse(g.gameDate)>=windowStart).length;
  const lastThree=games.slice(0,3).map(g=>g.gameDate);
  const compact=lastThree.length>=3&&Math.round((Date.parse(lastThree[0])-Date.parse(lastThree[2]))/86400000)<=4;
  return {daysBefore,week,compact,last};
 };
 const wa=workload(ga),wh=workload(gh);
 const loadRow=(code,w)=>'<div class="analyst-load-row"><b>'+clean(code)+'</b>'+(w?'<span>'+w.week+' utkání za posledních 7 dní</span><strong>'+w.daysBefore+' d.</strong><small>'+(w.daysBefore===1?'Zápas druhý den po sobě':w.compact?'3 zápasy v krátkém úseku':'Bez potvrzené výrazné krátkodobé zátěže')+'</small>':'<span>Chybí předchozí dokončené zápasy.</span>')+'</div>';
 extra+='<details class="analyst-fold"><summary>🧭 Zápasová zátěž <small>Back-to-back a 7 dní</small></summary><div class="analyst-fold-body">'+loadRow(ac,wa)+loadRow(hc,wh)+'<p class="analysis-small">Počítáno pouze z dostupných dokončených zápasů před termínem utkání. Údaj vpravo je počet kalendářních dní od posledního zápasu. Nezahrnuje cestování, časové zóny ani skutečnou regeneraci. Při neúplném rozpisu může být zátěž podhodnocena.</p></div></details>';
 extra+='<details class="analyst-fold"><summary>🏟️ Doma a venku</summary><div class="analyst-fold-body"><p>'+clean(ac)+' venku: '+clean(venue(ga,ac,false)||'nedostupné')+'</p><p>'+clean(hc)+' doma: '+clean(venue(gh,hc,true)||'nedostupné')+'</p></div></details>';
 const renderH2h=()=>h2h.length?h2h.map(g=>'<p>'+clean(g.gameDate)+' · '+clean(g.awayTeam.abbrev)+' '+Number(g.awayTeam.score)+' : '+Number(g.homeTeam.score)+' '+clean(g.homeTeam.abbrev)+'</p>').join(''):'<p>V načtené historii nebyl nalezen vzájemný zápas. Neznamená to, že týmy spolu nehrály.</p>';
 extra+='<details class="analyst-fold"><summary>🤝 Vzájemné zápasy</summary><div class="analyst-fold-body" id="analyst-h2h-body">'+renderH2h()+'<p class="analysis-small">Starší sezóny se doplňují na pozadí…</p></div></details>';
 markAnalyst('Forma a vzájemné zápasy zobrazeny');
 const extraRoot=card.querySelector('#analyst-extras');
 if(extraRoot){
  extraRoot.innerHTML=extra+'<div id="analyst-late-goalies" aria-live="polite"></div>';
  // Organize the existing report nodes into short topic groups without changing their data.
  const reportSections=[...extraRoot.children].filter(el=>el.matches('details.analyst-fold'));
  const groups=[
   {title:'📈 Forma a výkonnost týmů',hint:'Poslední zápasy · trendy · série',match:/Forma posledních zápasů|Zátěž a průběh formy|Gólový trend a série/},
   {title:'🏟️ Podmínky a historie zápasu',hint:'Zátěž · doma a venku · vzájemné zápasy',match:/Zápasová zátěž|Doma a venku|Vzájemné zápasy/}
  ];
  for(const group of groups){
   const nodes=reportSections.filter(el=>group.match.test(el.querySelector('summary')?.textContent||''));
   if(!nodes.length)continue;
   const folder=document.createElement('details');
   folder.className='analyst-fold analyst-report-group';
   folder.innerHTML='<summary>'+group.title+' <small>'+group.hint+'</small></summary><div class="analyst-fold-body analyst-report-group-body"></div>';
   extraRoot.insertBefore(folder,nodes[0]);
   const body=folder.querySelector('.analyst-report-group-body');
   nodes.forEach(node=>body.appendChild(node));
  }
 }
 const updateAnalystTimings=()=>{const slot=card.querySelector('#analyst-timing-detail');if(slot)slot.innerHTML=timingRows();};
 updateAnalystTimings();const extrasState=card.querySelector('#analyst-extras-state');if(extrasState)extrasState.textContent='Připraveno';
 // Historical head-to-head data is optional: never hold up the form and other sections.
 (async()=>{
  try {
 // Four earlier regular seasons; season history is descriptive, not an input to the goal model.
 const firstYear=Number(season.slice(0,4));
 if(Number.isInteger(firstYear)&&firstYear>=2010&&firstYear<=2100){
  const olderSeasons=Array.from({length:5},(_,i)=>{const y=firstYear-i-1;return String(y)+String(y+1)});
  const historyResults=await Promise.all(olderSeasons.map(async y=>{
   const endpoint='https://xxwqeiuyislnoxsmjuul.supabase.co/functions/v1/nhl-feed';
   const request=async code=>{
    const url=endpoint+'?kind=clubhistory&team='+encodeURIComponent(code)+'&season='+encodeURIComponent(y);
    const response=await fetch(url,{headers:{apikey:'sb_publishable_SfeHMIvUkYTuD3jCrWub8w_fPIY0B-G'}});
    if(!response.ok)throw Error('Historie NHL '+response.status);
    const data=await response.json();if(!Array.isArray(data.games))throw Error('Historie bez zápasů');
    return data;
   };
   const primary=await safe(()=>request(ac),12000);
   if(primary.ok)return primary;
   return safe(()=>request(hc),12000);
  }));
  const historical=[];
  for(let i=0;i<historyResults.length;i++){
   const res=historyResults[i];
   if(!res.ok||!Array.isArray(res.data?.games))continue;
   historical.push(...res.data.games.filter(g=>g.gameDate<day&&['OFF','FINAL'].includes(g.gameState)&&g.homeTeam?.score!=null&&g.awayTeam?.score!=null).map(g=>({...g,bangerSeason:olderSeasons[i]})));
  }
  h2h=unique([...h2h,...historical]).filter(g=>[g.awayTeam?.abbrev,g.homeTeam?.abbrev].includes(ac)&&[g.awayTeam?.abbrev,g.homeTeam?.abbrev].includes(hc)).sort((a,b)=>b.gameDate.localeCompare(a.gameDate)).slice(0,25);
 }

  } catch(e) { /* Keep already displayed current-season matchups. */ }
  const h2hBody=card.querySelector('#analyst-h2h-body');
  if(root.isConnected&&h2hBody)h2hBody.innerHTML=renderH2h();
 })();
 // Read-only 5v5 xG context: never alters the archived pregame forecast.
 const xgSlot=document.createElement('details');
 xgSlot.className='analyst-fold';
 xgSlot.innerHTML='<summary>📈 Kvalita šancí · xG 5 na 5</summary><div class="analyst-fold-body"><p class="analysis-small">Načítám MoneyPuck…</p></div>';
 if(extraRoot)extraRoot.appendChild(xgSlot);
 void (async()=>{
  try{
   const response=await fetch('https://xxwqeiuyislnoxsmjuul.supabase.co/functions/v1/nhl-feed?kind=moneypuck&entity=teams',{headers:{apikey:'sb_publishable_SfeHMIvUkYTuD3jCrWub8w_fPIY0B-G'}});
   if(!response.ok)throw Error('HTTP '+response.status);
   const csv=await response.text();
   const rows=mpParseCSV(csv);
   const aliases={FLA:['florida'],WSH:['washington'],LAK:['los angeles'],NJD:['new jersey'],NYI:['islanders'],NYR:['rangers'],SJS:['san jose'],STL:['st louis'],TBL:['tampa bay'],VGK:['vegas'],WPG:['winnipeg'],UTA:['utah','mammoth']};
   const lookup=code=>rows.find(row=>{
    if(String(row.situation||'').toLowerCase()!=='5on5')return false;
    const label=String(row.team||row.name||row.teamName||'').toLowerCase();
    return label===code.toLowerCase()||(aliases[code]||[]).some(a=>label.includes(a));
   });
   const rowA=lookup(ac),rowH=lookup(hc);
   const stats=row=>{
    if(!row)return null;
    const gf=Number(row.xGoalsFor),ga=Number(row.xGoalsAgainst);
    if(!Number.isFinite(gf)||!Number.isFinite(ga)||gf<0||ga<0||gf+ga<=0)return null;
    return {gf,ga,share:100*gf/(gf+ga)};
   };
   const a=stats(rowA),h=stats(rowH);
   if(!root.isConnected||!xgSlot.isConnected)return;
   const fmtX=v=>Number(v).toLocaleString('cs-CZ',{maximumFractionDigits:2});
   const line=(code,v)=>'<p><b>'+clean(code)+'</b>: xGF '+fmtX(v.gf)+' · xGA '+fmtX(v.ga)+' · podíl xG <b>'+fmtX(v.share)+' %</b></p>';
   const body=a&&h?line(ac,a)+line(hc,h)+'<p class="analysis-small">Sezonní souhrn 5 na 5 z MoneyPuck. Nejde o předzápasový snímek ani o samostatnou pravděpodobnost výhry. Aktuální statistiky mohou obsahovat i pozdější zápasy; do archivovaných predikcí nevstupují.</p>':'<p>Pro oba týmy nejsou ověřené hodnoty xGF a xGA 5 na 5. Nic nedopočítáváme odhadem.</p>';
   xgSlot.innerHTML='<summary>📈 Kvalita šancí · xG 5 na 5</summary><div class="analyst-fold-body">'+body+'</div>';
  }catch(e){
   if(root.isConnected&&xgSlot.isConnected)xgSlot.innerHTML='<summary>📈 Kvalita šancí · xG 5 na 5</summary><div class="analyst-fold-body"><p>MoneyPuck momentálně nedostupný. Výsledky xG nevymýšlíme.</p></div>';
  }
 })();
 const lastIds=[ga[0]?.id,gh[0]?.id];
 const boxes=await Promise.all(lastIds.map(fetchGoalieBox));
 if(!root.isConnected)return;
 const goalie=(result,code)=>{
  const data=result.data;if(!result.ok||!data)return null;
  const side=data.awayTeam?.abbrev===code?'awayTeam':data.homeTeam?.abbrev===code?'homeTeam':null;
  const list=side?data.playerByGameStats?.[side]?.goalies:null;if(!Array.isArray(list)||!list.length)return null;
  const g=selectOfficialStarter(list);
  if(!g)return null;
  const name=g.name?.default||[g.firstName?.default,g.lastName?.default].filter(Boolean).join(' ')||'Brankář';
  const match=String(g.saveShotsAgainst||'').match(/(\d+)\s*\/\s*(\d+)/);
  return {name,save:match&&Number(match[2])>0?fmt(100*Number(match[1])/Number(match[2]))+' %':'neuvedena',saved:match?Number(match[1]):null,shots:match?Number(match[2]):null,date:data.gameDate||null,against:Number.isFinite(Number(g.goalsAgainst))?Number(g.goalsAgainst):null};
 };
 markAnalyst('Boxscore brankářů');updateAnalystTimings();
 const goalies=[goalie(boxes[0],ac),goalie(boxes[1],hc)];
 state('goalies',goalies.some(Boolean));
 if(extraRoot&&extraRoot.isConnected){const goalieSlot=extraRoot.querySelector('#analyst-late-goalies');if(goalieSlot)goalieSlot.innerHTML='<details class="analyst-fold"><summary>🥅 Brankáři · poslední zápas</summary><div class="analyst-fold-body">'+goalies.map((g,i)=>'<p><b>'+clean(i===0?ac:hc)+':</b> '+(g?'<strong>'+clean(g.name)+'</strong><span class="analyst-goalie-metrics">Úspěšnost: <b>'+clean(g.save)+'</b>'+(g.saved!=null&&g.shots!=null?' · Zákroky: '+g.saved+'/'+g.shots:'')+(g.against!=null?' · Inkasované góly: '+g.against:'')+'</span><span class="analyst-goalie-date">'+(g.date?'Zápas: '+clean(g.date):'Datum zápasu neuvedeno')+'</span>':'Údaje nedostupné')+'</p>').join('')+'<p class="analysis-small">Jde pouze o poslední dostupné utkání každého týmu, nikoli sezónní úspěšnost nebo potvrzené brankáře příštího zápasu. Sezónní brankářské statistiky doplníme až po ověření jejich datového zdroje.</p></div></details>';}
 const skaterSummary=(result,code)=>{
  if(!result.ok||!result.data)return null;
  const data=result.data;
  const side=data.awayTeam?.abbrev===code?'awayTeam':data.homeTeam?.abbrev===code?'homeTeam':null;
  const groups=side?data.playerByGameStats?.[side]:null;
  if(!groups)return null;
  const skaters=['forwards','defense'].flatMap(k=>Array.isArray(groups[k])?groups[k]:[]);
  if(!skaters.length)return null;
  const numeric=(v)=>Number.isFinite(Number(v))?Number(v):0;
  const name=p=>p.name?.default||[p.firstName?.default,p.lastName?.default].filter(Boolean).join(' ')||'Hráč';
  const leaders=skaters.map(p=>({name:name(p),goals:numeric(p.goals),assists:numeric(p.assists),points:numeric(p.points),shots:numeric(p.sog??p.shots),hits:numeric(p.hits),blocks:numeric(p.blockedShots??p.blocks),toi:p.toi||p.timeOnIce||null})).sort((a,b)=>b.points-a.points||b.shots-a.shots).slice(0,3);
  const shots=skaters.reduce((sum,p)=>sum+numeric(p.sog??p.shots),0);
  const goals=skaters.reduce((sum,p)=>sum+numeric(p.goals),0);
  const hits=skaters.reduce((sum,p)=>sum+numeric(p.hits),0);
  const blocks=skaters.reduce((sum,p)=>sum+numeric(p.blockedShots??p.blocks),0);
  const penaltyMinutes=skaters.reduce((sum,p)=>sum+numeric(p.pim??p.penaltyMinutes),0);
  return {leaders,shots,goals,hits,blocks,penaltyMinutes,date:data.gameDate||null};
 };
 const skaters=[skaterSummary(boxes[0],ac),skaterSummary(boxes[1],hc)];
 const bangerSampleGames=async(games,code)=>{
  const ids=games.slice(0,5).map(g=>g.id).filter(Boolean);
  const results=await Promise.all(ids.map(fetchGoalieBox));
  const records=results.map(r=>{
   if(!r.ok||!r.data)return null;
   const own=skaterSummary(r,code);
   if(!own)return null;
   const away=r.data.awayTeam?.abbrev,home=r.data.homeTeam?.abbrev;
   const opponent=away===code?home:home===code?away:null;
   const against=opponent?skaterSummary(r,opponent):null;
   return {...own,shotsAgainst:against?.shots??null};
  }).filter(Boolean);
  if(records.length<3)return null;
  const sum=key=>records.reduce((n,r)=>n+r[key],0);
  const against=records.map(r=>r.shotsAgainst).filter(Number.isFinite);
  return {n:records.length,shots:sum('shots')/records.length,shotsAgainst:against.length>=3?against.reduce((a,b)=>a+b,0)/against.length:null,shotsAgainstN:against.length,hits:sum('hits')/records.length,blocks:sum('blocks')/records.length,penaltyMinutes:sum('penaltyMinutes')/records.length};
 };
 const bangerSamples=await Promise.all([bangerSampleGames(ga,ac),bangerSampleGames(gh,hc)]);
 if(!root.isConnected)return;
 const bangerGoalieSample=async(games,code)=>{
  const ids=games.slice(0,5).map(g=>g.id).filter(Boolean);
  const results=await Promise.all(ids.map(fetchGoalieBox));
  let saves=0,shots=0,starts=0;
  const byGoalie=new Map();
  for(let i=0;i<results.length;i++){
   const result=results[i];
   if(!result.ok||!result.data)continue;
   const data=result.data;
   const side=data.awayTeam?.abbrev===code?'awayTeam':data.homeTeam?.abbrev===code?'homeTeam':null;
   const goalies=side?data.playerByGameStats?.[side]?.goalies:null;
   if(!Array.isArray(goalies)||!goalies.length)continue;
   const starter=selectOfficialStarter(goalies);
   if(!starter)continue; // Never infer the starting goalie from array order.
   const match=String(starter.saveShotsAgainst||'').match(/(\d+)\s*\/\s*(\d+)/);
   if(!match||Number(match[2])<=0)continue;
   const saved=Number(match[1]),faced=Number(match[2]);
   if(saved>faced)continue;
   const playerId=String(starter.playerId||starter.id||starter.name?.default||starter.lastName?.default||'unknown');
   const playerName=starter.name?.default||[starter.firstName?.default,starter.lastName?.default].filter(Boolean).join(' ')||'Neznámý brankář';
   const row=byGoalie.get(playerId)||{id:playerId,name:playerName,starts:0,saves:0,shots:0,lastDate:null};
   row.starts++;row.saves+=saved;row.shots+=faced;
   const date=games.find(g=>String(g.id)===String(ids[i]))?.gameDate||null;
   if(date&&(!row.lastDate||date>row.lastDate))row.lastDate=date;
   byGoalie.set(playerId,row);
   saves+=saved;shots+=faced;starts++;
  }
  const players=[...byGoalie.values()].map(x=>({...x,pct:100*x.saves/x.shots})).sort((a,b)=>b.starts-a.starts||b.shots-a.shots);
  return {starts,saves,shots,pct:shots>0?100*saves/shots:null,players,coverage:ids.length};
 };
 const bangerGoalieSamples=await Promise.all([bangerGoalieSample(ga,ac),bangerGoalieSample(gh,hc)]);
 if(!root.isConnected)return;
 const bangerSpecialTeams=async(games,code)=>{
  const ids=games.slice(0,5).map(g=>g.id).filter(Boolean);
  const results=await Promise.all(ids.map(id=>safe(()=>get('https://api-web.nhle.com/v1/gamecenter/'+encodeURIComponent(id)+'/right-rail'),3500)));
  let ppGoals=0,ppChances=0,pkAllowed=0,pkFaced=0,n=0;
  const fraction=v=>{
   const m=String(v??'').match(/(\d+)\s*\/\s*(\d+)/);
   return m?[Number(m[1]),Number(m[2])]:null;
  };
  for(let index=0;index<results.length;index++){
   const result=results[index];
   const game=games.find(g=>String(g.id)===String(ids[index]));
   if(!result.ok||!result.data)continue;
   const data=result.data;
   const side=game?.awayTeam?.abbrev===code?'away':game?.homeTeam?.abbrev===code?'home':null;
   const other=side==='away'?'home':'away';
   if(!side)continue;
   const rows=data.teamGameStats??data.summary?.teamGameStats;
   if(!Array.isArray(rows))continue;
   const row=rows.find(x=>/power.?play/i.test(String(x.category||x.name||'')));
   if(!row)continue;
   const own=fraction(row[side+'Value']??row[side+'Team']);
   const opp=fraction(row[other+'Value']??row[other+'Team']);
   if(!own||!opp||own[1]<0||opp[1]<0)continue;
   ppGoals+=own[0];ppChances+=own[1];pkAllowed+=opp[0];pkFaced+=opp[1];n++;
  }
  return n>=3?{n,ppGoals,ppChances,pkAllowed,pkFaced,ppPct:ppChances>0?100*ppGoals/ppChances:null,pkPct:pkFaced>0?100*(pkFaced-pkAllowed)/pkFaced:null}:null;
 };
 const bangerSpecial=await Promise.all([bangerSpecialTeams(ga,ac),bangerSpecialTeams(gh,hc)]);
 if(!root.isConnected)return;
 const skaterSection='<details class="analyst-fold"><summary>🏒 Hráči a týmové ukazatele <small>Poslední dostupný zápas</small></summary><div class="analyst-fold-body">'+skaters.map((s,i)=>'<div class="analyst-skater-team"><h4>'+clean(i===0?ac:hc)+'</h4>'+(s?'<p>Střely hráčů: <b>'+s.shots+'</b> · Góly: <b>'+s.goals+'</b> · Hity: <b>'+s.hits+'</b> · Bloky: <b>'+s.blocks+'</b></p>'+(s.shots>0?'<p>Úspěšnost střelby v tomto utkání: <b>'+fmt(100*s.goals/s.shots)+' %</b></p>':'')+'<p><b>Nejproduktivnější hráči zápasu</b></p>'+s.leaders.map(p=>'<p>'+clean(p.name)+' · '+p.points+' bodů ('+p.goals+'+'+p.assists+') · '+p.shots+' střel'+(p.toi?' · čas na ledě '+clean(p.toi):'')+'</p>').join('')+'<p class="analysis-small">Datum: '+clean(s.date||'neuvedeno')+'</p>':'<p>Individuální statistiky nejsou dostupné.</p>')+'</div>').join('')+'<p class="analysis-small">Jedná se o údaje z posledního dostupného utkání, nikoli sezónní průměry. Součet hráčských statistik nemusí odpovídat všem oficiálním týmovým metrikám. xG, Corsi a Fenwick nelze bez ověřených dat o střeleckých pokusech spolehlivě vypočítat.</p></div></details>';
 if(extraRoot&&extraRoot.isConnected)extraRoot.insertAdjacentHTML('beforeend',skaterSection);
 const bangerMetrics=(row,code)=>{
  if(!row)return clean(code)+': aktuální tabulkové statistiky nejsou dostupné.';
  const n=Number(row.gamesPlayed)||0;
  if(!n)return clean(code)+': zatím není dost odehraných utkání.';
  const number=(v)=>Number.isFinite(Number(v))?Number(v):null;
  const goalsFor=number(row.goalFor),goalsAgainst=number(row.goalAgainst);
  const shotsFor=number(row.shotsForPerGame),shotsAgainst=number(row.shotsAgainstPerGame);
  const diff=goalsFor!=null&&goalsAgainst!=null?goalsFor-goalsAgainst:null;
  const points=number(row.points);
  const recent=row.l10Wins!=null&&row.l10Losses!=null?
    'Bilance posledních deseti zápasů: '+row.l10Wins+' výher, '+row.l10Losses+' porážek'+(row.l10OtLosses!=null?' a '+row.l10OtLosses+' proher po prodloužení':'')+'. ':'';
  const streak=row.streakCode&&row.streakCount?'Aktuální série: '+clean(row.streakCode)+' '+Number(row.streakCount)+'. ':'';
  return clean(code)+' má '+n+' odehraných zápasů'+(points!=null?', '+points+' bodů':'')+
   (diff!=null?' a gólový rozdíl '+(diff>0?'+':'')+diff+'. ':'. ')+
   (goalsFor!=null&&goalsAgainst!=null?'Celkem vstřelil '+goalsFor+' a inkasoval '+goalsAgainst+' gólů. ':'')+
   recent+streak;
 };
 const bangerCompare=()=>{
  if(!ar||!hr)return 'Pro srovnání tabulkové síly nejsou dostupná úplná data obou týmů.';
  const a=Number(ar.pointPctg),h=Number(hr.pointPctg);
  if(!Number.isFinite(a)||!Number.isFinite(h))return 'Bodová úspěšnost v tabulce není pro oba týmy dostupná.';
  const delta=Math.abs(a-h)*100;
  return delta<3?'Bodová úspěšnost obou týmů je podobná.':
   'Podle bodové úspěšnosti má zatím navrch '+clean(a>h?ac:hc)+' o přibližně '+delta.toFixed(1).replace('.',',')+' procentního bodu.';
 };
 const bangerShotReport=(skaters,code)=>{
  if(!skaters)return clean(code)+': střelecká data posledního zápasu nejsou dostupná.';
  const attempts=Number(skaters.shots),goals=Number(skaters.goals);
  if(!Number.isFinite(attempts)||attempts<=0)return clean(code)+': počet střel v posledním utkání není ověřen.';
  return clean(code)+' v posledním dostupném zápase vyslal '+attempts+' střel na branku a skóroval '+goals+'krát. Úspěšnost zakončení byla '+fmt(100*goals/attempts)+' procenta. Jde o jediné utkání, ne o dlouhodobou střeleckou úroveň.';
 };
 const bangerRestReport=(games,code)=>{
  const played=games.filter(g=>g.gameDate&&[g.awayTeam?.abbrev,g.homeTeam?.abbrev].includes(code))
   .map(g=>g.gameDate).sort().reverse();
  const unique=[...new Set(played)];
  if(!unique.length)return clean(code)+': datum posledního utkání není k dispozici.';
  const days=Math.round((Date.parse(day+'T12:00:00Z')-Date.parse(unique[0]+'T12:00:00Z'))/86400000);
  if(!Number.isFinite(days)||days<0)return clean(code)+': odpočinek nelze spolehlivě určit.';
  const between=unique.length>1?Math.round((Date.parse(unique[0]+'T12:00:00Z')-Date.parse(unique[1]+'T12:00:00Z'))/86400000):null;
  return clean(code)+' odehrál poslední dostupné utkání '+clean(unique[0])+'. Do dne zápasu uplynulo '+days+' kalendářních dní'+(days===1?', což odpovídá druhému zápasu ve dvou dnech':'.')+
   (between===1?' Také předchozí dvojice zápasů následovala ve dvou dnech.':'')+
   ' Bez informací o cestování a skutečném nasazení hráčů nejde únavu přesně kvantifikovat.';
 };
 const bangerRecentForm=(games,code,count)=>{
  const list=games.slice(0,count);
  if(list.length<Math.min(count,3))return null;
  let wins=0,goalsFor=0,goalsAgainst=0;
  const opponentStrength=[];
  for(const game of list){
   const own=game.homeTeam?.abbrev===code?game.homeTeam:game.awayTeam;
   const opp=game.homeTeam?.abbrev===code?game.awayTeam:game.homeTeam;
   if(!own||!opp||!Number.isFinite(Number(own.score))||!Number.isFinite(Number(opp.score)))continue;
   goalsFor+=Number(own.score);goalsAgainst+=Number(opp.score);
   if(Number(own.score)>Number(opp.score))wins++;
   const opponent=find(opp.abbrev);
   const played=Number(opponent?.gamesPlayed);
   if(played>0&&Number.isFinite(Number(opponent?.points)))opponentStrength.push(Number(opponent.points)/(2*played));
  }
  return {n:list.length,wins,goalsFor,goalsAgainst,opponentStrength};
 };
 const bangerFormText=(games,code)=>{
  const f5=bangerRecentForm(games,code,5),f10=bangerRecentForm(games,code,10),f15=bangerRecentForm(games,code,15);
  if(!f5)return clean(code)+': není dostatek dokončených zápasů pro porovnání formy.';
  const describe=f=>f.wins+' výher z '+f.n+' zápasů, '+fmt(f.goalsFor/f.n)+' vstřeleného a '+fmt(f.goalsAgainst/f.n)+' inkasovaného gólu na utkání';
  const opponents=f10?.opponentStrength||f5.opponentStrength;
  const difficulty=opponents.length>=3?'Průměrná bodová úspěšnost soupeřů v dostupné sezonní tabulce byla '+fmt(100*opponents.reduce((a,b)=>a+b,0)/opponents.length)+' procenta. ':'';
  return clean(code)+': posledních '+f5.n+' utkání '+describe(f5)+'. '+
   (f10&&f10.n>f5.n?'V posledních '+f10.n+' utkáních '+describe(f10)+'. ':'')+
   (f15&&f15.n>(f10?.n||f5.n)?'Za posledních '+f15.n+' utkání '+describe(f15)+'. ':'')+
   (f10&&f10.n>=8?'Gólový trend oproti desetizápasovému průměru: '+(f5.goalsFor/f5.n>=f10.goalsFor/f10.n?'rostoucí':'klesající')+' útočná produktivita ('+fmt(f5.goalsFor/f5.n)+' vs '+fmt(f10.goalsFor/f10.n)+' gólu na zápas). ':'')+
   difficulty+'Srovnání formy má omezenou vypovídací hodnotu kvůli krátkému vzorku.';
 };
 const bangerSnapshot=()=>{
  const seasonGoals=[af,aa,hf,ha].every(Number.isFinite);
  const expectedAway=seasonGoals?Math.max(.4,Math.min(6,(af+ha)/2)):null;
  const expectedHome=seasonGoals?Math.max(.4,Math.min(6,(hf+aa)/2)):null;
  const total=expectedAway!=null?expectedAway+expectedHome:null;
  const poissonTail=(lambda,threshold)=>{
   let probability=0,term=Math.exp(-lambda);
   for(let n=0;n<threshold;n++){probability+=term;term*=lambda/(n+1)}
   return Math.max(0,Math.min(1,1-probability));
  };
  const goalChances=total!=null?
   'Podle nezávislého Poissonova modelu je pravděpodobnost alespoň pěti gólů '+fmt(100*poissonTail(total,5))+' procent a alespoň šesti gólů '+fmt(100*poissonTail(total,6))+' procent. Jde o nekalibrované modelové odhady, nikoli jistotu. ':'';
  const expectedGoals=total!=null?'Zjednodušený sezonní model očekává přibližně '+fmt(total)+' gólu celkem, z toho '+fmt(expectedAway)+' pro '+clean(ac)+' a '+fmt(expectedHome)+' pro '+clean(hc)+'.':'Odhad počtu gólů zatím není dostupný.';
  const favorite=expectedAway==null?'Favorita zatím nelze určit.':Math.abs(expectedAway-expectedHome)<.35?'Gólové profily naznačují vyrovnaný zápas.':'Gólové profily mírně zvýhodňují '+clean(expectedAway>expectedHome?ac:hc)+'.';
  const a=skaters[0],h=skaters[1];
  const shots=a?.shots>0&&h?.shots>0?'V posledním dostupném utkání zaznamenal '+clean(ac)+' '+a.shots+' střel hráčů na branku a '+clean(hc)+' '+h.shots+'. Jde o minulý výkon, nikoli predikci počtu střel.':'Pro spolehlivou predikci počtu střel chybí sezonní střelecké průměry obou týmů.';
  const physical=a&&h&&Number.isFinite(a.hits)&&Number.isFinite(h.hits)?'V posledním dostupném utkání zaznamenal '+clean(ac)+' '+a.hits+' hitů a '+clean(hc)+' '+h.hits+' hitů. Z jednoho utkání nelze určit, zda příští zápas bude tvrdý.':'Tvrdost zápasu zatím nelze spolehlivě odhadnout bez dlouhodobých statistik hitů a trestů.';
  const direct=h2h.filter(g=>[g.homeTeam?.abbrev,g.awayTeam?.abbrev].includes(ac)&&[g.homeTeam?.abbrev,g.awayTeam?.abbrev].includes(hc));
  const meetings=direct.filter(g=>Number.isFinite(Number(g.homeTeam?.score))&&Number.isFinite(Number(g.awayTeam?.score)));
  const meetingStats=meetings.length>=2?
   'V posledních '+meetings.length+' dostupných vzájemných zápasech padlo průměrně '+
   fmt(meetings.reduce((sum,g)=>sum+Number(g.homeTeam.score)+Number(g.awayTeam.score),0)/meetings.length)+
   ' gólu na utkání. Malý vzorek nemusí předpovídat příští výsledek. ':'';
  const rivalry=direct.length?'V dostupné historii je '+direct.length+' posledních vzájemných utkání. Jejich výsledky samy o sobě nedokazují rivalitu ani zvýšenou tvrdost zápasu.':'Vzájemná historie v dostupném vzorku chybí; rivalitu nelze z dat potvrdit.';
  return expectedGoals+' '+goalChances+favorite+' '+shots+' '+physical+' '+bangerSampleText(bangerSamples[0],ac)+bangerSampleText(bangerSamples[1],hc)+' '+bangerGoalieText(bangerGoalieSamples[0],ac)+bangerGoalieText(bangerGoalieSamples[1],hc)+' '+bangerSpecialText(bangerSpecial[0],ac)+bangerSpecialText(bangerSpecial[1],hc)+' '+bangerPhysicalOutlook()+' '+meetingStats+rivalry;
 };
 const bangerSampleText=(sample,code)=>sample?
  clean(code)+': za '+sample.n+' posledních dostupných utkání průměrně '+fmt(sample.shots)+' střel na branku, '+fmt(sample.hits)+' hitů a '+fmt(sample.blocks)+' bloků a '+fmt(sample.penaltyMinutes)+' trestných minut hráčů na zápas. ':
  clean(code)+': není dost dostupných boxscore pro vícezápasový vzorek. ';
 const bangerPhysicalOutlook=()=>{
  const a=bangerSamples[0],h=bangerSamples[1];
  if(!a||!h)return 'Pro hodnocení fyzické náročnosti chybí dostatek nedávných zápasů obou týmů.';
  const hits=a.hits+h.hits;
  const minutes=a.penaltyMinutes+h.penaltyMinutes;
  return 'Oba týmy v posledních dostupných zápasech dohromady zaznamenávaly v průměru '+
   fmt(hits)+' hitů a '+fmt(minutes)+' trestných minut hráčů na dva týmové zápasy. '+
   'To popisuje jejich nedávný herní styl, nikoli předpověď konkrétního počtu hitů nebo vyloučení. '+
   'Hity a trestné minuty nejsou samy o sobě důkazem rivality.';
 };
 const bangerGoalieText=(sample,code)=>sample?
  'Brankáři, kteří nastoupili od začátku za '+clean(code)+', měli v '+sample.starts+' posledních dostupných utkáních souhrnnou úspěšnost zákroků '+fmt(sample.pct)+' procent ('+sample.saves+' z '+sample.shots+' střel). ':
  'Pro '+clean(code)+' není dost údajů o zákrocích brankářů v posledních zápasech. ';
 const bangerSpecialText=(sample,code)=>{
  if(!sample)return clean(code)+': nedostatek ověřených údajů o přesilovkách a oslabeních v posledních zápasech. ';
  return clean(code)+': za '+sample.n+' dostupných utkání přesilovky '+
   (sample.ppPct==null?'bez dostatku příležitostí':fmt(sample.ppPct)+' procent ('+sample.ppGoals+' z '+sample.ppChances+')')+
   ', oslabení '+(sample.pkPct==null?'bez dostatku příležitostí':fmt(sample.pkPct)+' procent ('+(sample.pkFaced-sample.pkAllowed)+' ubráněných z '+sample.pkFaced+')')+'. ';
 };
 const bangerWeightedForecast=()=>{
  if(![af,aa,hf,ha].every(Number.isFinite))return null;
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const recentA=bangerRecentForm(ga,ac,5),recentH=bangerRecentForm(gh,hc,5);
  const baselineA=clamp((af+ha)/2,.4,6),baselineH=clamp((hf+aa)/2,.4,6);
  let away=baselineA,home=baselineH;
  const factors=['sezonní góly a inkasované branky'];
  if(recentA&&recentH){
   const recentAway=clamp((recentA.goalsFor/recentA.n+recentH.goalsAgainst/recentH.n)/2,.4,6);
   const recentHome=clamp((recentH.goalsFor/recentH.n+recentA.goalsAgainst/recentA.n)/2,.4,6);
   away=.8*away+.2*recentAway;home=.8*home+.2*recentHome;
   factors.push('forma posledních pěti utkání (20 %)');
  }
  // Mild home-ice factor, not a claim of a calibrated empirical advantage.
  away*=.985;home*=1.015;
  factors.push('malá výhoda domácího prostředí (±1,5 %)');
  if(bangerGoalieSamples[0]?.starts>=3&&bangerGoalieSamples[1]?.starts>=3&&Number.isFinite(bangerGoalieSamples[0].pct)&&Number.isFinite(bangerGoalieSamples[1].pct)){
   // A higher recent save percentage of opposing goalies slightly lowers expected goals.
   away*=clamp(1+(90-bangerGoalieSamples[1].pct)*.006,.96,1.04);
   home*=clamp(1+(90-bangerGoalieSamples[0].pct)*.006,.96,1.04);
   factors.push('nedávná úspěšnost brankářů (nejvýše ±4 %)');
  }
  if(bangerSpecial[0]&&bangerSpecial[1]){
   const a=bangerSpecial[0],h=bangerSpecial[1];
   if(a.ppPct!=null&&h.pkPct!=null)away*=clamp(1+(a.ppPct-(100-h.pkPct))*.001,.97,1.03);
   if(h.ppPct!=null&&a.pkPct!=null)home*=clamp(1+(h.ppPct-(100-a.pkPct))*.001,.97,1.03);
   factors.push('přesilovky a oslabení (nejvýše ±3 %)');
  }
  // Recent H2H is descriptive only: older rosters are not predictive evidence.
  return {away:clamp(away,.4,6),home:clamp(home,.4,6),factors,form:!!(recentA&&recentH)};
 };
 const bangerVerdict=()=>{
  const complete=[af,aa,hf,ha].every(Number.isFinite);
  const weighted=bangerWeightedForecast();
  const away=weighted?.away??null;
  const home=weighted?.home??null;
  const total=away==null?null:away+home;
  const shots=bangerSamples;
  const goalies=bangerGoalieSamples;
  const special=bangerSpecial;
  const covered=[complete,!!shots[0],!!shots[1],!!goalies[0],!!goalies[1],!!special[0],!!special[1]];
  const coverage=covered.filter(Boolean).length;
  const confidence=coverage>=7?'vyšší pokrytí dat':coverage>=4?'střední pokrytí dat':'omezené pokrytí dat';
  const lines=[];
  lines.push('Góly: '+(total==null?'nedostatek sezonních údajů':fmt(total)+' očekávaných celkem (vážený orientační model; '+clean(ac)+' '+fmt(away)+', '+clean(hc)+' '+fmt(home)+')')+'.');
  lines.push('Průběh: '+(total==null?'bez jasného favorita podle gólových průměrů':Math.abs(away-home)<.35?'vyrovnaný podle gólových profilů':'mírná modelová výhoda '+clean(away>home?ac:hc))+'.');
  lines.push('Střely: '+(shots[0]&&shots[1]?clean(ac)+' '+fmt(shots[0].shots)+', '+clean(hc)+' '+fmt(shots[1].shots)+' na zápas v posledních '+shots[0].n+' a '+shots[1].n+' utkáních':'nedostatek srovnatelných posledních utkání')+'.');
  lines.push('Fyzická hra: '+(shots[0]&&shots[1]?fmt(shots[0].hits+shots[1].hits)+' hitů obou týmů v součtu jejich průměrů; tvrdost příštího zápasu není jistá':'nedostatek údajů o hitech')+'.');
  lines.push('Brankáři: '+(goalies[0]&&goalies[1]?clean(ac)+' '+fmt(goalies[0].pct)+' %, '+clean(hc)+' '+fmt(goalies[1].pct)+' % zákroků v nedávných startech':'chybí srovnatelná forma brankářů')+'.');
  lines.push('Speciální týmy: '+(special[0]&&special[1]?clean(ac)+' PP '+(special[0].ppPct==null?'bez dat':fmt(special[0].ppPct)+' %')+', '+clean(hc)+' PP '+(special[1].ppPct==null?'bez dat':fmt(special[1].ppPct)+' %'):'neúplná data o přesilovkách')+'.');
  lines.push('Vzájemné zápasy: '+(h2h.length?h2h.length+' dostupných utkání, podrobné výsledky v samostatné sekci':'v dostupném vzorku nejsou')+'.');
  lines.push('Spolehlivost: '+confidence+' ('+coverage+'/7 dostupných datových oblastí). Nejde o statisticky kalibrovanou pravděpodobnost správné předpovědi; rivalitu ani výsledek nelze z těchto čísel potvrdit.');
  return lines.join(' ');
 };
 const bangerH2HReport=()=>{
  const games=h2h.filter(g=>Number.isFinite(Number(g.homeTeam?.score))&&Number.isFinite(Number(g.awayTeam?.score)));
  if(!games.length)return 'V dostupných sezonních rozpisech nejsou nalezena dokončená vzájemná utkání. Neznamená to, že týmy spolu nikdy nehrály.';
  const aw=games.filter(g=>(g.awayTeam.abbrev===ac?Number(g.awayTeam.score)>Number(g.homeTeam.score):Number(g.homeTeam.score)>Number(g.awayTeam.score))).length;
  const hw=games.length-aw;
  const avg=games.reduce((sum,g)=>sum+Number(g.homeTeam.score)+Number(g.awayTeam.score),0)/games.length;
  const results=games.slice(0,5).map(g=>clean(g.gameDate)+': '+clean(g.awayTeam.abbrev)+' '+Number(g.awayTeam.score)+' : '+Number(g.homeTeam.score)+' '+clean(g.homeTeam.abbrev)).join('; ');
  const homeWins=games.filter(g=>g.homeTeam.abbrev===hc&&Number(g.homeTeam.score)>Number(g.awayTeam.score)).length;
  const homeGames=games.filter(g=>g.homeTeam.abbrev===hc).length;
  const seasonOf=g=>{if(g.bangerSeason)return String(g.bangerSeason);const d=String(g.gameDate||'');const y=Number(d.slice(0,4));const m=Number(d.slice(5,7));if(!Number.isFinite(y)||!Number.isFinite(m))return 'neznámá';const start=m>=9?y:y-1;return start+'/'+(start+1)};
  const seasons=[...new Set(games.map(seasonOf))];
  const bySeason=seasons.map(y=>y+': '+games.filter(g=>seasonOf(g)===y).length+' utkání').join('; ');
  return 'Posledních '+games.length+' dostupných vzájemných zápasů: '+clean(ac)+' '+aw+' výher, '+clean(hc)+' '+hw+' výher. Průměr '+fmt(avg)+' gólu na utkání. '+clean(hc)+' doma: '+homeWins+' výher z '+homeGames+' vzájemných utkání. Historie podle sezon: '+bySeason+'. Výsledky (hosté : domácí): '+results+'. '+(games.length<3?'Velmi malý vzorek. ':'')+'Starší sezony mají pro současnou formu omezenou vypovídací hodnotu; tato historie zatím nemění gólový model.';
 };
 const bangerTracker=await (async()=>{
  const key='banger-prediction-tracker-v1';
  let records=[];
  try{const parsed=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(parsed))records=parsed.filter(x=>x&&x.id&&Number.isFinite(x.away)&&Number.isFinite(x.home)).slice(-150)}catch(e){}
  const forecast=bangerWeightedForecast();
  const gameId=String(id);
  const final=['OFF','FINAL'].includes(String(d.gameState||''))&&Number.isFinite(Number(d.awayTeam?.score))&&Number.isFinite(Number(d.homeTeam?.score));
  const existing=records.find(x=>x.id===gameId);
  if(!existing&&forecast&&!final&&day>=new Date().toISOString().slice(0,10)){
   records.push({id:gameId,day,ac,hc,away:forecast.away,home:forecast.home,savedAt:new Date().toISOString(),status:'pending'});
  }
  if(final){
   const row=records.find(x=>x.id===gameId);
   if(row&&row.status==='pending'){
    row.status='final';row.actualAway=Number(d.awayTeam.score);row.actualHome=Number(d.homeTeam.score);
    row.goalError=Math.abs(row.away-row.actualAway)+Math.abs(row.home-row.actualHome);
    const predDiff=row.away-row.home,realDiff=row.actualAway-row.actualHome;
    row.correctSide=Math.abs(predDiff)<.001||realDiff===0?null:Math.sign(predDiff)===Math.sign(realDiff);
   }
  }
  const pending=records.filter(x=>x.status==='pending'&&x.id!==gameId&&x.day<=new Date().toISOString().slice(0,10)).slice(0,8);
  const refreshed=await Promise.all(pending.map(async row=>{
   const result=await safe(()=>get('https://api-web.nhle.com/v1/gamecenter/'+encodeURIComponent(row.id)+'/landing'),4500);
   return {row,data:result.ok?result.data:null};
  }));
  let updated=0;
  for(const {row,data:game} of refreshed){
   if(!game||!['OFF','FINAL'].includes(String(game.gameState||'')))continue;
   if(!Number.isFinite(Number(game.awayTeam?.score))||!Number.isFinite(Number(game.homeTeam?.score)))continue;
   if(String(game.awayTeam?.abbrev)!==row.ac||String(game.homeTeam?.abbrev)!==row.hc)continue;
   row.status='final';row.actualAway=Number(game.awayTeam.score);row.actualHome=Number(game.homeTeam.score);
   row.goalError=Math.abs(row.away-row.actualAway)+Math.abs(row.home-row.actualHome);
   const diff=row.away-row.home,actual=row.actualAway-row.actualHome;
   row.correctSide=Math.abs(diff)<.001||actual===0?null:Math.sign(diff)===Math.sign(actual);
   updated++;
  }
  if(!root.isConnected)return 'Kontrola předpovědí přerušena.';




























































































































































  records=records.slice(-150);
  try{localStorage.setItem(key,JSON.stringify(records))}catch(e){}
  const finished=records.filter(x=>x.status==='final');
  const scored=finished.filter(x=>x.correctSide!==null);
  const correct=scored.filter(x=>x.correctSide).length;
  const avgError=finished.length?finished.reduce((sum,x)=>sum+x.goalError,0)/finished.length:null;
  const current=records.find(x=>x.id===gameId);
  return 'Uložené předzápasové predikce v tomto prohlížeči: '+records.length+'. Vyhodnocené zápasy: '+finished.length+'. '+
   (scored.length?'Správně určený tým s vyšším očekáváním gólů: '+correct+' z '+scored.length+'. ':'')+
   (avgError!==null?'Průměrný součet absolutních odchylek gólů obou týmů: '+fmt(avgError)+'. ':'')+
   (current?'Tento zápas: '+(current.status==='final'?'vyhodnocen':'předzápasová predikce uložena')+' ('+fmt(current.away)+' : '+fmt(current.home)+'). ':'')+
   'Záznamy jsou pouze v místním úložišti tohoto prohlížeče; neukládají se zpětně pro již odehrané zápasy. Při otevření Analystu se automaticky zkontroluje až osm dříve uložených utkání a doplní se jejich výsledky. Nejde o ověřenou dlouhodobou přesnost.';
 })();
 const narrative=[];
 const section=(heading,body)=>narrative.push('<h4>'+heading+'</h4><p>'+body+'</p>');
 const completeSeason=[af,aa,hf,ha].every(Number.isFinite);
 const leaderText=(s,code)=>s?.leaders?.length?'Za '+clean(code)+' v posledním dostupném zápase vynikl '+clean(s.leaders[0].name)+' s '+s.leaders[0].points+' body, '+s.leaders[0].shots+' střelami.':'U '+clean(code)+' nejsou dostupné ověřené individuální statistiky z posledního utkání.';
 section('Závěrečný expertní verdikt',bangerVerdict());
 section('Vážený predikční model',(()=>{
  const m=bangerWeightedForecast();
  if(!m)return 'Pro vážený model chybí úplné sezonní gólové průměry.';
  return 'Orientační očekávání: '+clean(ac)+' '+fmt(m.away)+' gólu, '+clean(hc)+' '+fmt(m.home)+' gólu, dohromady '+fmt(m.away+m.home)+'. Zohledněno: '+m.factors.join(', ')+'. Historické vzájemné zápasy zůstávají popisným kontextem, nikoli automatickou úpravou skóre. Koeficienty jsou konzervativní návrhové váhy, zatím bez zpětné kalibrace na výsledcích; nejde o garantovanou přesnost.';
 })());
 section('BANGER Prediction Tracker',bangerTracker);
 section('Kontrola dat predikce',(()=>{
  const m=bangerWeightedForecast();
  const hasSeason=[af,aa,hf,ha].every(Number.isFinite);
  const recentA=bangerRecentForm(ga,ac,5),recentH=bangerRecentForm(gh,hc,5);
  const goalieA=bangerGoalieSamples[0],goalieH=bangerGoalieSamples[1];
  const specialA=bangerSpecial[0],specialH=bangerSpecial[1];
  const signals=[
   ['Sezonní gólové průměry',hasSeason],
   ['Forma obou týmů',!!(recentA&&recentH)],
   ['Brankářské statistiky obou týmů',!!(goalieA&&goalieH)],
   ['Přesilovky a oslabení obou týmů',!!(specialA&&specialH)],
   ['Historie vzájemných zápasů',h2h.length>0]
  ];
  const available=signals.filter(x=>x[1]).length;
  const details=signals.map(x=>x[0]+': '+(x[1]?'dostupné':'nedostupné')).join('; ');
  const caution='Pokrytí '+available+' z '+signals.length+' oblastí. '+details+'. ';
  if(!m)return caution+'Číselnou predikci nelze sestavit bez sezonních gólových průměrů.';
  const baseAway=Math.max(.4,Math.min(6,(af+ha)/2)),baseHome=Math.max(.4,Math.min(6,(hf+aa)/2));
  return caution+'Sezonní základ '+clean(ac)+' '+fmt(baseAway)+', '+clean(hc)+' '+fmt(baseHome)+'. Po korekcích '+clean(ac)+' '+fmt(m.away)+', '+clean(hc)+' '+fmt(m.home)+'. Změna oproti základu: '+clean(ac)+' '+fmt(m.away-baseAway)+', '+clean(hc)+' '+fmt(m.home-baseHome)+' gólu. Výsledek je orientační, bez zpětného ověření přesnosti. Chybějící statistiky se nenahrazují odhady.';
 })());
 section('Vzájemné zápasy',bangerH2HReport());




































































































































































 section('Tabulková síla a dlouhodobá stabilita',bangerMetrics(ar,ac)+' '+bangerMetrics(hr,hc)+' '+bangerCompare()+' Jde o popis dosavadní sezony, nikoli jistotu výsledku.');
 section('Střelecká aktivita a efektivita',bangerShotReport(skaters[0],ac)+' '+bangerShotReport(skaters[1],hc)+' Vyšší úspěšnost střelby z jediného utkání sama o sobě neznamená lepší útok.');
 section('Odpočinek a náročnost programu',bangerRestReport(ga,ac)+' '+bangerRestReport(gh,hc));
 section('Forma za 5, 10 a 15 zápasů, trend a síla soupeřů',bangerFormText(ga,ac)+' '+bangerFormText(gh,hc)+' Výkonnost proti silnějším soupeřům může mít jinou váhu než stejné výsledky proti slabším týmům.');
 section('ADVANCED STATS · srovnání týmů',(()=>{
  const rows=[
   ['Střely / zápas',bangerSamples[0]?.shots,bangerSamples[1]?.shots,'higher'],
   ['Hity / zápas',bangerSamples[0]?.hits,bangerSamples[1]?.hits,'neutral'],
   ['Bloky / zápas',bangerSamples[0]?.blocks,bangerSamples[1]?.blocks,'neutral'],
   ['Trestné minuty / zápas',bangerSamples[0]?.penaltyMinutes,bangerSamples[1]?.penaltyMinutes,'lower'],
   ['SV% startujících brankářů',bangerGoalieSamples[0]?.shots>0?100*bangerGoalieSamples[0].saves/bangerGoalieSamples[0].shots:null,bangerGoalieSamples[1]?.shots>0?100*bangerGoalieSamples[1].saves/bangerGoalieSamples[1].shots:null,'higher'],
   ['PP%',bangerSpecial[0]?.ppPct,bangerSpecial[1]?.ppPct,'higher'],
   ['PK%',bangerSpecial[0]?.pkPct,bangerSpecial[1]?.pkPct,'higher']
  ];
  const valid=v=>v!=null&&Number.isFinite(Number(v));
  const cell=(v,other,mode)=>{
   const better=valid(v)&&valid(other)&&Math.abs(v-other)>.00001&&(mode==='higher'?v>other:mode==='lower'?v<other:false);
   return '<td'+(better?' style="color:#75edb3;font-weight:800"':'')+'>'+(valid(v)?fmt(v):'—')+'</td>';
  };
  const table='<div class="tablewrap"><table class="banger-advanced-table"><thead><tr><th>Ukazatel</th><th>'+clean(ac)+'</th><th>'+clean(hc)+'</th></tr></thead><tbody>'+rows.map(([label,away,home,mode])=>'<tr><td>'+label+'</td>'+cell(away,home,mode)+cell(home,away,mode)+'</tr>').join('')+'</tbody></table></div>';
  return '<p class="analysis-small">Vzorek: '+(bangerSamples[0]?.n??'—')+' / '+(bangerSamples[1]?.n??'—')+' zápasů. Zeleně je zvýrazněna příznivější hodnota u jednoznačně směrových ukazatelů. Hity a bloky nejsou automaticky známkou lepší hry.</p>'+table+'<p class="analysis-small">SV% představuje souhrn startujících brankářů ve vzorku, ne potvrzeného startéra příštího zápasu. Corsi%, Fenwick%, xGF% a HDCF% vyžadují ověřené podrobné 5v5 údaje.</p>';
 })());
 section('Střely, hity a bloky z posledních utkání',bangerSampleText(bangerSamples[0],ac)+bangerSampleText(bangerSamples[1],hc)+' Jde o průměry malého vzorku, ne o potvrzenou předpověď příštího utkání.');
 section('Fyzická náročnost a trestné minuty',bangerPhysicalOutlook());
 section('Aktuální výkonnost brankářů',bangerGoalieText(bangerGoalieSamples[0],ac)+bangerGoalieText(bangerGoalieSamples[1],hc)+' Statistiky se vztahují ke skutečně nasazeným brankářům v minulých zápasech, nikoli k potvrzenému startérovi příštího utkání.');
 section('Přesilovky a oslabení',bangerSpecialText(bangerSpecial[0],ac)+bangerSpecialText(bangerSpecial[1],hc)+' Hodnoty vycházejí z malého vzorku dokončených zápasů, nikoli ze sezonních souhrnů. Příští počet vyloučení není znám.');
 section('Forma za pět a deset zápasů a síla soupeřů',bangerFormText(ga,ac)+' '+bangerFormText(gh,hc)+' Výkonnost proti silnějším soupeřům může mít jinou váhu než stejné výsledky proti slabším týmům.');
 section('Celkový obraz utkání',completeSeason?'V zápase '+clean(ac)+' proti '+clean(hc)+' se střetnou dva odlišné sezónní gólové profily. Hosté dávají průměrně '+fmt(af)+' gólu a inkasují '+fmt(aa)+' na zápas. Domácí skórují '+fmt(hf)+'krát a inkasují '+fmt(ha)+'krát na utkání. '+(Math.abs((af+ha)-(hf+aa))<0.4?'Gólové průměry naznačují poměrně vyrovnaný souboj.':'Zjednodušené porovnání gólových průměrů mírně zvýhodňuje '+clean((af+ha)>(hf+aa)?ac:hc)+'.'):'Chybí úplné sezónní průměry obou týmů, proto nelze spolehlivě určit výhodu podle útoku a obrany.');
 section('Útočná síla a obrana',completeSeason?'Útok '+clean(ac)+' s '+fmt(af)+' góly na zápas narazí na obranu '+clean(hc)+', která inkasuje '+fmt(ha)+' gólu. Opačná dvojice má hodnoty '+fmt(hf)+' vstřelených a '+fmt(aa)+' inkasovaných gólů. Tyto průměry neříkají, kolik střel nebo vyložených šancí týmy vytvářejí. Efektivitu mohou zásadně ovlivnit brankáři, přesilovky a aktuální sestavy.':'Porovnání útoku s obranou je omezeno chybějícími sezónními údaji.');
 const formDescription=(code,f)=>f?clean(code)+' vyhrál '+f.wins+' z posledních '+f.n+' dostupných utkání a v nich vstřelil průměrně '+fmt(f.scored)+' a inkasoval '+fmt(f.allowed)+' gólu.':'Pro '+clean(code)+' nejsou k dispozici alespoň tři dokončené zápasy.';
 section('Forma a výkonnost',formDescription(ac,fa)+' '+formDescription(hc,fh)+' Krátká forma je doplňující ukazatel, ne záruka výsledku.');
 const venueText=(games,code,homeSide)=>{const list=games.filter(g=>(homeSide?g.homeTeam:g.awayTeam).abbrev===code).slice(0,12);if(!list.length)return 'Bilance '+clean(code)+' není dostupná.';const wins=list.filter(g=>Number((homeSide?g.homeTeam:g.awayTeam).score)>Number((homeSide?g.awayTeam:g.homeTeam).score)).length;return clean(code)+' má '+wins+' výher z '+list.length+' dostupných '+(homeSide?'domácích':'venkovních')+' utkání'+(list.length<3?' (velmi malý vzorek).':'.')};
 section('Domácí a venkovní prostředí',venueText(ga,ac,false)+' '+venueText(gh,hc,true)+' Výsledky z omezeného vzorku nemusí odpovídat celosezónní bilanci.');
 section('Klíčoví hráči a střelecká aktivita',leaderText(skaters[0],ac)+' '+leaderText(skaters[1],hc)+' '+skaters.map((s,i)=>s?'V posledním utkání '+clean(i===0?ac:hc)+' zaznamenali sledovaní hráči '+s.shots+' střel, '+s.hits+' hitů a '+s.blocks+' bloků.':'').join(' ')+' Jde pouze o jeden zápas; nejde o sezónní pořadí ani o potvrzení účasti hráčů v příštím utkání.');
 const projectedGoalies=async()=>{
  const read=async path=>{try{const response=await fetch('./'+path+'?t='+Math.floor(Date.now()/900000),{cache:'no-store'});return response.ok?await response.json():null}catch(e){return null}};
  const [starterData,lineupData,rosterData,rotowireData]=await Promise.all([read('starting_goalies.json'),read('lineups.json'),read('nhl_rosters.json'),read('rotowire_goalies.json')]);
  const alias={OTT:'senators',BUF:'sabres',ANA:'ducks',BOS:'bruins',CAR:'hurricanes',CBJ:'blue jackets',CGY:'flames',CHI:'blackhawks',COL:'avalanche',DAL:'stars',DET:'red wings',EDM:'oilers',FLA:'panthers',LAK:'kings',MIN:'wild',MTL:'canadiens',NJD:'devils',NSH:'predators',NYI:'islanders',NYR:'rangers',PHI:'flyers',PIT:'penguins',SEA:'kraken',SJS:'sharks',STL:'blues',TBL:'lightning',TOR:'maple leafs',UTA:'mammoth',VAN:'canucks',VGK:'golden knights',WPG:'jets',WSH:'capitals'};
  const team=(obj,code)=>Object.entries(obj||{}).find(([key])=>key.toLowerCase()===String(alias[code]||code).toLowerCase())?.[1]||null;
  return [ac,hc].map(code=>{
   const l=team(lineupData?.teams,code),roster=team(rosterData?.teams,code);
   const matchId=String(d.id||d.gameId||'');
   const selected=selectPregameGoalie(d,code,starterData,rotowireData);
   const name=selected?.name;
   const status=selected?.status;
   const checked=selected?.checkedAt;
   const source=selected?.source;
   const rosterNames=roster?.goalies||[];
   const lineupNames=l?.goalies||[];
   const listed=[...rosterNames,...lineupNames].some(x=>String(x).trim().toLowerCase()===String(name||'').trim().toLowerCase());
   const recent=checked&&Number.isFinite(Date.parse(checked))&&Date.now()-Date.parse(checked)>=0&&Date.now()-Date.parse(checked)<24*3600000;
   const sameGame=!matchId||!selected?.gameId||String(selected.gameId)===matchId;
   const valid=(status==='confirmed'||status==='projected')&&listed&&recent&&sameGame&&/^https:\/\//.test(String(source||''));
   return valid?{name,status,source,checked,code,gameId:selected.gameId||null,rosterVerified:listed,gameVerified:!!(matchId&&selected.gameId&&sameGame)}:null;
  });
 };
 const seasonPlayerStats=await Promise.all([ac,hc].map(async (name,i)=>{
  const raw=String(name||'').toLowerCase();
  const teamCode=raw.includes('utah')?'UTA':raw.includes('montreal')||raw.includes('montréal')?'MTL':NHL_TEAMS.find(t=>t[0].toLowerCase()===raw||t[1].toLowerCase()===raw)?.[0];
  if(!teamCode)return {ok:false,data:null,teamCode:'NEZNAMY',attempts:[],reason:'Neznámý tým: '+name};
  const result=await safe(()=>teamApi('clubstats',teamCode),8500);
  const data=result.data;
  const skaters=Array.isArray(data?.skaters)?data.skaters.length:null;
  const goalies=Array.isArray(data?.goalies)?data.goalies.length:null;
  const attempts=[{url:'Supabase nhl-feed?kind=clubstats&team='+teamCode,skaters,goalies,error:result.error||null}];
  return result.ok&&(skaters!==null||goalies!==null)?{...result,teamCode,attempts}:{ok:false,data:null,teamCode,attempts};
 }));
 const seasonPlayerSection='<section class="analysis-section"><h3>📈 Sezonní hráči a brankáři · NHL</h3><p class="analysis-small">Oficiální sezonní souhrny. Hodnoty na 60 minut se nepočítají bez ověřeného celkového času na ledě.</p>'+seasonPlayerStats.map((result,i)=>{
  const code=i===0?ac:hc;
  if(!result.ok||!result.data)return '<h4>'+clean(code)+'</h4><p>Sezonní statistiky NHL nejsou dostupné. <b>Diagnostika v20</b></p><p class="analysis-small">Diagnostika v20: kód '+clean(result.teamCode||'—')+'. '+(result.attempts||[]).map(a=>clean(a.url.replace('https://api-web.nhle.com/v1',''))+' — '+(a.error?'chyba: '+clean(a.error):'hráči: '+(a.skaters??'—')+', brankáři: '+(a.goalies??'—'))).join('; ')+'</p>';
  const data=result.data;
  const name=p=>p.firstName?.default&&p.lastName?.default?p.firstName.default+' '+p.lastName.default:p.name?.default||p.lastName?.default||'Hráč';
  const n=v=>Number.isFinite(Number(v))?Number(v):null;
  const sk=Array.isArray(data.skaters)?data.skaters.slice().sort((a,b)=>(n(b.points)||0)-(n(a.points)||0)).slice(0,8):[];
  const gl=Array.isArray(data.goalies)?data.goalies.slice().sort((a,b)=>(n(b.gamesPlayed)||0)-(n(a.gamesPlayed)||0)).slice(0,4):[];
  const goalieSeasonSv=p=>{
    const fields=[p.savePctg,p.savePct,p.savePercentage,p.savePercentageValue,p.svPct,p.svPctg];
    for(const raw of fields){if(raw==null||raw==='')continue;const value=Number(String(raw).replace('%','').replace(',','.'));if(Number.isFinite(value)&&value>=0&&value<=100){return (value<=1?value*100:value).toFixed(1)+' %';}}
    const saved=Number(p.saves??p.saveCount??p.totalSaves);
    const against=Number(p.shotsAgainst??p.shotsFaced??p.totalShotsAgainst);
    if(Number.isFinite(saved)&&Number.isFinite(against)&&against>0&&saved>=0&&saved<=against)return (saved/against*100).toFixed(1)+' %';
    return null;
  };
  const fmtStat=v=>v==null?'—':clean(String(v));
  return '<h4>'+clean(code)+'</h4><p><b>Nejproduktivnější hráči sezony</b></p>'+(sk.length?'<div class="tablewrap"><table><thead><tr><th>Hráč</th><th>Z</th><th>G</th><th>A</th><th>B</th><th>S</th></tr></thead><tbody>'+sk.map(p=>'<tr><td>'+clean(name(p))+'</td><td>'+fmtStat(p.gamesPlayed)+'</td><td>'+fmtStat(p.goals)+'</td><td>'+fmtStat(p.assists)+'</td><td>'+fmtStat(p.points)+'</td><td>'+fmtStat(p.shots)+'</td></tr>').join('')+'</tbody></table></div>':'<p>Hráčská data nedostupná.</p>')+
  '<p><b>Brankáři sezony</b></p>'+(gl.length?'<div class="tablewrap"><table><thead><tr><th>Brankář</th><th>Z</th><th>V</th><th>SV%</th><th>GAA</th></tr></thead><tbody>'+gl.map(p=>'<tr><td>'+clean(name(p))+'</td><td>'+fmtStat(p.gamesPlayed)+'</td><td>'+fmtStat(p.wins)+'</td><td>'+fmtStat(goalieSeasonSv(p))+'</td><td>'+fmtStat(p.goalsAgainstAverage==null?null:Number(p.goalsAgainstAverage).toFixed(2))+'</td></tr>').join('')+'</tbody></table></div>':'<p>Brankářská data nedostupná.</p>');
 }).join('')+'</section>';
 const playerFormResults=await Promise.all([ga,gh].map(async(games)=>{
  const ids=games.slice(0,5).map(g=>g.id).filter(Boolean);
  return Promise.all(ids.map(gameId=>safe(()=>get('https://api-web.nhle.com/v1/gamecenter/'+encodeURIComponent(gameId)+'/boxscore'),3500)));
 }));
 const playerFormSection='<section class="analysis-section"><h3>🏒 Forma jednotlivých hráčů · posledních 5 zápasů</h3><p class="analysis-small">Souhrn pouze z dostupných boxscore. G/60 a P/60 se počítají z reálně zaznamenaného času na ledě, nejde o 5v5 statistiky.</p>'+playerFormResults.map((results,i)=>{
  const code=i===0?ac:hc,players=new Map();let covered=0;
  const minutes=value=>{const match=String(value??'').trim().match(/^(\d+):(\d{2})(?::(\d{2}))?$/);return match?Number(match[1])+Number(match[2])/60+(match[3]?Number(match[3])/3600:0):null};
  for(const result of results){
   if(!result.ok||!result.data)continue;
   const d=result.data,side=d.awayTeam?.abbrev===code?'awayTeam':d.homeTeam?.abbrev===code?'homeTeam':null;
   const group=side?d.playerByGameStats?.[side]:null;if(!group)continue;
   covered++;
   for(const p of [...(group.forwards||[]),...(group.defense||[])]){
    const id=String(p.playerId||p.id||p.name?.default||p.lastName?.default||'');if(!id)continue;
    const name=p.name?.default||[p.firstName?.default,p.lastName?.default].filter(Boolean).join(' ')||'Hráč';
    const x=players.get(id)||{name,g:0,a:0,shots:0,hits:0,blocks:0,toi:0,games:0};
    const n=v=>Number.isFinite(Number(v))?Number(v):0;
    x.g+=n(p.goals);x.a+=n(p.assists);x.shots+=n(p.sog??p.shots);x.hits+=n(p.hits);x.blocks+=n(p.blockedShots??p.blocks);
    x.toi+=minutes(p.toi??p.timeOnIce)??0;x.games++;players.set(id,x);
   }
  }
  const top=[...players.values()].sort((a,b)=>(b.g+b.a)-(a.g+a.a)||b.shots-a.shots).slice(0,10);
  return '<h4>'+clean(code)+' · '+covered+' zápasů</h4>'+(top.length?'<div class="tablewrap"><table class="banger-advanced-table"><thead><tr><th>Hráč</th><th>B</th><th>G/60</th><th>P/60</th><th>Stř.</th></tr></thead><tbody>'+top.map(p=>'<tr><td>'+clean(p.name)+'</td><td>'+(p.g+p.a)+'</td><td>'+(p.toi>0?fmt(60*p.g/p.toi):'—')+'</td><td>'+(p.toi>0?fmt(60*(p.g+p.a)/p.toi):'—')+'</td><td>'+p.shots+'</td></tr>').join('')+'</tbody></table></div>':'<p>Individuální data nejsou dostupná.</p>');
 }).join('')+'</section>';
 const projected=await projectedGoalies();
 const expertGoalieCards=projected.map((p,i)=>{const code=i===0?ac:hc;const state=p?.status==='confirmed'?'✓ CONFIRMED':p?.status==='projected'?'◷ PROJECTED':'? UNKNOWN';const color=p?.status==='confirmed'?'#75edb3':p?.status==='projected'?'#ffce81':'#9db2c6';return '<div style="padding:14px;border:1px solid #306a8c;border-radius:13px;background:#0b1b35;flex:1;min-width:180px"><b>'+clean(code)+'</b><p style="margin:8px 0;color:'+color+'">'+state+'</p><strong>'+clean(p?.name||'Start zatím neznámý')+'</strong>'+(p?'<p class="analysis-small">Ověřeno: '+clean(new Date(p.checked).toLocaleString('cs-CZ'))+'</p><a href="'+clean(p.source)+'" target="_blank" rel="noopener noreferrer">RotoWire / zdroj ↗</a>':'<p class="analysis-small">Bez aktuálně ověřeného startu pro tento zápas.</p>')+'</div>'}).join('');
 const expertGoalieSection='<section class="analysis-section"><h3>🥅 Brankáři a sestavy · '+clean(day)+'</h3><p>Stav startu se vztahuje výhradně k tomuto zápasu. PROJECTED není potvrzení.</p><div style="display:flex;flex-wrap:wrap;gap:12px">'+expertGoalieCards+'</div><p class="analysis-small">Kompletní seznam: <a href="./goalies.html" target="_blank" rel="noopener noreferrer">BANGER GOALIE CENTER ↗</a></p></section>';
 const projectedSentence=projected.map((p,i)=>p?'Za '+clean(i===0?ac:hc)+' je v aktuální projekci '+clean(p.name)+' ('+(p.status==='confirmed'?'potvrzený start':'předpokládaný start')+').':'U '+clean(i===0?ac:hc)+' není dostupný aktuálně ověřený projektovaný brankář.').join(' ');
 section('Brankářský faktor',projectedSentence+' Hodnocení se řídí ověřenou projekcí, nikoli automaticky brankářem z minulého utkání. Pokud není projekce dostupná, nepřiřazujeme minulému brankáři předpokládaný start.');

 const days=games=>games.length?Math.round((Date.parse(day)-Date.parse(games[0].gameDate))/86400000):null;
 const da=days(ga),dh=days(gh);
 section('Odpočinek a rozpis',(da!=null?'Od posledního dostupného zápasu hostů uplynulo '+da+' kalendářních dní. ':'U hostů chybí historie odpočinku. ')+(dh!=null?'U domácích jde o '+dh+' dní. ':'U domácích chybí historie odpočinku. ')+' Únava hráčů, cestování a zdravotní stav nejsou ověřeny.');
 section('Možný průběh po třetinách','V úvodní třetině může rozhodnout disciplinovanost a první proměněné šance. Ve druhé části se mohou projevit rozdíly v útočné produktivitě a hloubce sestavy, kterou ale dostupná data plně neměří. Ve třetí třetině by tým ztrácející gól mohl zvýšit útočné riziko. Jde o obecné podmíněné scénáře, nikoli o znalost konkrétní taktiky.');
 section('Závěrečný pohled',completeSeason?'Podle sezónních gólových průměrů '+(Math.abs((af+ha)-(hf+aa))<0.4?'nelze jednoznačně zvýhodnit jeden tým.':'má mírnou výhodu '+clean((af+ha)>(hf+aa)?ac:hc)+'.')+' Největší nejistotou zůstávají skutečné sestavy, speciální týmy a výkon brankářů. Textový rozbor vysvětluje dostupné statistiky, ale sám o sobě nezvyšuje přesnost pravděpodobnostního modelu.':'Kvůli neúplným sezónním datům nelze odpovědně určit favorita.');

 // ANALYST 2.0: compact comparison, verified metrics and context, no fabricated xG.
 // For scheduled games the immutable server snapshot is the canonical forecast.
 // The browser's richer exploratory model remains available as a separate calculation.
 // Shared deterministic BANGER core v3 (also implemented in nhl-prediction-collect).
 // Inputs: NHL season goals for/against per game; optional MoneyPuck 5v5 xG shares.
 const bangerCoreV3=(af,aa,hf,ha,awayShare=null,homeShare=null)=>{
  if(![af,aa,hf,ha].every(Number.isFinite))return null;
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const away=clamp((af+ha)/2*.985,.4,6),home=clamp((hf+aa)/2*1.015,.4,6);
  const ready=[awayShare,homeShare].every(v=>v!==null&&Number.isFinite(v));
  const correction=ready?clamp((awayShare-homeShare)*.4,-.08,.08):null;
  return {away,home,xgAway:ready?clamp(away*(1+correction),.4,6):null,xgHome:ready?clamp(home*(1-correction),.4,6):null,version:'banger-core-v3-season-home'};
 };
 const localIntelligenceModel=bangerWeightedForecast();
 const coreForecast=bangerCoreV3(af,aa,hf,ha);
 let canonicalSnapshot=null;
 if(['FUT','PRE'].includes(String(d.gameState||''))){
  try{
   const endpoint='https://xxwqeiuyislnoxsmjuul.supabase.co/rest/v1/nhl_prediction_archive?select=game_id,baseline_away,baseline_home,experimental_away,experimental_home,model_version,experimental_version,advanced_away,advanced_home,advanced_version,advanced_factors,status&game_id=eq.'+encodeURIComponent(String(id))+'&limit=1';
   const result=await safe(async()=>{const response=await fetch(endpoint,{headers:{apikey:'sb_publishable_SfeHMIvUkYTuD3jCrWub8w_fPIY0B-G'}});if(!response.ok)throw Error('Archive '+response.status);return response.json()},5500);
   const row=result.ok&&Array.isArray(result.data)?result.data[0]:null;
   if(row&&Number.isFinite(Number(row.baseline_away))&&Number.isFinite(Number(row.baseline_home))&&row.baseline_away!==null&&row.baseline_home!==null)canonicalSnapshot=row;
  }catch(e){console.warn('Server forecast unavailable',e)}
 }
 const intelligenceModel=canonicalSnapshot?{away:Number(canonicalSnapshot.baseline_away),home:Number(canonicalSnapshot.baseline_home),factors:['centrální předzápasový archiv · '+String(canonicalSnapshot.model_version||'server')],form:false}:coreForecast||localIntelligenceModel;
 const intelligenceNum=v=>v==null||!Number.isFinite(Number(v))?'—':fmt(Number(v));
 const intelligenceRecent=[bangerRecentForm(ga,ac,5),bangerRecentForm(gh,hc,5)];
 const intelligenceRest=games=>{const date=games.find(g=>g.gameDate&&g.gameDate<day)?.gameDate;return date?Math.round((Date.parse(day+'T12:00:00Z')-Date.parse(date+'T12:00:00Z'))/86400000):null};
 const intelligenceRestDays=[intelligenceRest(ga),intelligenceRest(gh)];
 const intelligenceMetric=(label,left,right,note)=>'<div style="padding:12px 0;border-bottom:1px solid rgba(114,184,217,.18)"><div style="font-size:12px;color:#b4d6ed;margin-bottom:6px">'+clean(label)+'</div><div style="display:grid;grid-template-columns:minmax(0,1fr) 16px minmax(0,1fr);gap:8px;text-align:center;align-items:center"><b style="color:#79dfff">'+clean(left)+'</b><span style="opacity:.5">:</span><b style="color:#f5c18b">'+clean(right)+'</b></div>'+(note?'<small style="display:block;text-align:center;opacity:.7;margin-top:5px">'+clean(note)+'</small>':'')+'</div>';
 const goalieCenterCards=[ac,hc].map((code,i)=>{
  const projectedGoalie=projected[i],sample=bangerGoalieSamples[i];
  const state=projectedGoalie?.status==='confirmed'?'✓ Potvrzený start':projectedGoalie?.status==='projected'?'◷ Předpokládaný start':'? Start nepotvrzen';
  const goalieRows=(sample?.players||[]).map(p=>'<div style="padding:9px 0;border-top:1px solid #ffffff22"><b>'+clean(p.name)+'</b><div class="analysis-small">'+p.starts+' startů · '+p.saves+'/'+p.shots+' zákroků · SV% '+fmt(p.pct)+' %'+(p.lastDate?' · naposledy '+clean(p.lastDate):'')+'</div></div>').join('');
  return '<div style="border:1px solid #4ab4d066;border-radius:13px;padding:12px;min-width:0;background:#091d34"><b style="color:#8feeff">'+clean(code)+'</b><p style="margin:7px 0"><strong>'+clean(projectedGoalie?.name||'Jméno není ověřeno')+'</strong></p><small>'+state+'</small><p class="analysis-small">Posledních 5 týmových utkání · '+(sample?.starts||0)+' doložených startů. Souhrnná SV%: '+(sample?.pct!=null?fmt(sample.pct)+' %':'—')+'</p>'+ (goalieRows||'<p class="analysis-small">Nedostatek ověřených boxscore pro jednotlivé brankáře.</p>')+'</div>';
 }).join('');
 const goalieCenterSection='<details class="analyst-fold" open><summary>🥅 BANGER GOALIE MODULE <small>Starty · zákroky · SV%</small></summary><div class="analyst-fold-body"><p class="analysis-small">Stav startu pochází z aktuální projekce pro tento zápas; statistiky níže z posledních pěti utkání týmu. Minulé starty nejsou potvrzením dnešní sestavy.</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:10px">'+goalieCenterCards+'</div><p class="analysis-small">Přesné statistiky jednotlivých brankářů se počítají pouze ze zápasů s explicitně označeným startujícím brankářem a dostupnými zákroky. Procento je vážené počtem střel. Zatím není započteno do serverového CORE 3.1.</p></div></details>';
 const intelligenceGoalie=projected.map((p,i)=>'<div style="padding:12px;border:1px solid rgba(108,189,225,.3);border-radius:12px;min-width:0"><b>'+clean(i===0?ac:hc)+'</b><p style="margin:6px 0">'+clean(p?.name||'Start není ověřen')+'</p><small style="color:'+(p?.status==='confirmed'?'#80eab4':'#f5ca8d')+'">'+(p?.status==='confirmed'?'✓ Potvrzený start':p?.status==='projected'?'◷ Předpokládaný start':'? Neověřený start')+'</small></div>').join('');

 // Reuse the verified MoneyPuck CSV feed already used in Advanced > xG.
 const mpTeamResult=await safe(async()=>{
  const response=await fetch('https://xxwqeiuyislnoxsmjuul.supabase.co/functions/v1/nhl-feed?kind=moneypuck&entity=teams',{headers:{apikey:'sb_publishable_SfeHMIvUkYTuD3jCrWub8w_fPIY0B-G'}});
  if(!response.ok)throw Error('MoneyPuck HTTP '+response.status);
  return mpParseCSV(await response.text());
 },8500);
 const mpTeamRows=mpTeamResult.ok&&Array.isArray(mpTeamResult.data)?mpTeamResult.data:[];
 const mpTeamLookup=(code)=>{
  const teamNames={UTA:['utah','mammoth'],MTL:['montreal','canadiens'],ANA:['anaheim','ducks'],BOS:['boston','bruins'],BUF:['buffalo','sabres'],CAR:['carolina','hurricanes'],CBJ:['columbus','blue jackets'],CGY:['calgary','flames'],CHI:['chicago','blackhawks'],COL:['colorado','avalanche'],DAL:['dallas','stars'],DET:['detroit','red wings'],EDM:['edmonton','oilers'],FLA:['florida','panthers'],LAK:['los angeles','kings'],MIN:['minnesota','wild'],NJD:['new jersey','devils'],NSH:['nashville','predators'],NYI:['islanders'],NYR:['rangers'],OTT:['ottawa','senators'],PHI:['philadelphia','flyers'],PIT:['pittsburgh','penguins'],SEA:['seattle','kraken'],SJS:['san jose','sharks'],STL:['st louis','blues'],TBL:['tampa bay','lightning'],TOR:['toronto','maple leafs'],VAN:['vancouver','canucks'],VGK:['vegas','golden knights'],WPG:['winnipeg','jets'],WSH:['washington','capitals']};
  const aliases=teamNames[code]||[];
  return mpTeamRows.find(row=>{
   if(String(row.situation||'').toLowerCase()!=='5on5')return false;
   const value=String(row.team||row.name||row.teamName||'').toLowerCase();
   return value===code.toLowerCase()||aliases.some(alias=>value.includes(alias));
  })||null;
 };
 const mpTeams=[mpTeamLookup(ac),mpTeamLookup(hc)];
 const mpCols=mpTeamRows[0]?Object.keys(mpTeamRows[0]):[];
 const mpField=(row,key)=>row?mpValue(row,key,mpCols):NaN;
 const mpFmt=(row,key)=>{const n=mpField(row,key);return Number.isFinite(n)?n.toFixed(2):'—'};
 const mpComplete=mpTeams.every(Boolean);
 const mpComparison=intelligenceMetric('xG vytvořené · 5v5',mpFmt(mpTeams[0],'xGoalsFor'),mpFmt(mpTeams[1],'xGoalsFor'),'MoneyPuck · sezona · absolutní součet')+
 intelligenceMetric('xGA povolené · 5v5',mpFmt(mpTeams[0],'xGoalsAgainst'),mpFmt(mpTeams[1],'xGoalsAgainst'),'MoneyPuck · sezona · absolutní součet; nižší je lepší')+
 intelligenceMetric('Corsi % · 5v5',mpFmt(mpTeams[0],'corsiPercentage'),mpFmt(mpTeams[1],'corsiPercentage'),'MoneyPuck · podíl střeleckých pokusů')+
 intelligenceMetric('Fenwick % · 5v5',mpFmt(mpTeams[0],'fenwickPercentage'),mpFmt(mpTeams[1],'fenwickPercentage'),'MoneyPuck · podíl neblokovaných pokusů')+
 '<p class="analysis-small">'+(mpComplete?'Zdroj: MoneyPuck přes nhl-feed · 5v5. Údaje nejsou započteny do stávajícího modelu očekávaných gólů.':'Některé týmové záznamy 5v5 nejsou dostupné. Chybějící hodnoty nejsou odhadovány.')+'</p>';

 const experimentalModel=(()=>{
  if(canonicalSnapshot&&canonicalSnapshot.experimental_away!==null&&canonicalSnapshot.experimental_home!==null&&Number.isFinite(Number(canonicalSnapshot.experimental_away))&&Number.isFinite(Number(canonicalSnapshot.experimental_home)))return {away:Number(canonicalSnapshot.experimental_away),home:Number(canonicalSnapshot.experimental_home),shares:[],server:true};
  if(!intelligenceModel||!mpComplete)return null;
  const v=[mpField(mpTeams[0],'xGoalsFor'),mpField(mpTeams[0],'xGoalsAgainst'),mpField(mpTeams[1],'xGoalsFor'),mpField(mpTeams[1],'xGoalsAgainst')];
  if(!v.every(x=>Number.isFinite(x)&&x>=0)||v[0]+v[1]<=0||v[2]+v[3]<=0)return null;
  const shares=[v[0]/(v[0]+v[1]),v[2]/(v[2]+v[3])];
  const core=bangerCoreV3(af,aa,hf,ha,shares[0],shares[1]);
  return core?{away:core.xgAway,home:core.xgHome,shares,server:false}:null;
 })();
 const experimentalSection='<details class="analyst-fold" open><summary>🧠 PREDICTION ENGINE 2.0 <small>Experimentální · nevalidováno</small></summary><div class="analyst-fold-body">'+
 (experimentalModel?intelligenceMetric('Původní model · očekávané góly',intelligenceNum(intelligenceModel.away),intelligenceNum(intelligenceModel.home),(canonicalSnapshot?'Centrální předzápasový archiv · '+clean(canonicalSnapshot.model_version||'server'):'BANGER CORE v3 · sezona a domácí prostředí'))+
 intelligenceMetric('Experimentální model · očekávané góly',intelligenceNum(experimentalModel.away),intelligenceNum(experimentalModel.home),(experimentalModel.server?'Centrální předzápasový archiv · '+clean(canonicalSnapshot.experimental_version||'xG'):'BANGER CORE v3 · xG 5v5, korekce maximálně ±8 %'))+
 intelligenceMetric('Podíl xG při 5v5',experimentalModel.shares.length?(experimentalModel.shares[0]*100).toFixed(1)+' %':'—',experimentalModel.shares.length?(experimentalModel.shares[1]*100).toFixed(1)+' %':'—','MoneyPuck · xGF / (xGF + xGA)'):
 '<p>Chybí ověřená xG data pro oba týmy. Experimentální model není dostupný.</p>')+
 '<p class="analysis-small"><b>Experimentální model není zpětně otestovaný.</b> Nejde o kalibrovanou pravděpodobnost ani prokázané zlepšení přesnosti. Start brankáře tento výpočet zatím nemění.</p></div></details>';

 // Capture the experimental forecast only before a game starts. Never retroactively
 // calculate historical experimental forecasts using current MoneyPuck season totals.
 if(experimentalModel&&['FUT','PRE'].includes(String(d.gameState||''))){
  try{
   const key='banger-prediction-tracker-v1';
   const records=JSON.parse(localStorage.getItem(key)||'[]');
   if(Array.isArray(records)){
    const row=records.find(x=>String(x.id)===String(id)&&x.status==='pending');
    if(row&&!Number.isFinite(Number(row.experimentalAway))&&!Object.prototype.hasOwnProperty.call(row,'experimentalAway')){
     row.experimentalAway=experimentalModel.away;
     row.experimentalHome=experimentalModel.home;
     row.experimentalSavedAt=new Date().toISOString();
     row.experimentalVersion=experimentalModel.server?String(canonicalSnapshot.experimental_version||'server-xg-share-v1'):'xg-share-v1';
     localStorage.setItem(key,JSON.stringify(records));
    }
   }
  }catch(e){console.warn('Experimental prediction snapshot unavailable',e)}
 }
 const coreVersion=canonicalSnapshot?String(canonicalSnapshot.model_version||'Archiv bez verze'):'banger-core-v3-season-home · lokální výpočet';
 const coreSource=canonicalSnapshot?'Centrální archiv Supabase · předzápasová predikce':'Lokální výpočet · zápas bez serverového snímku';
 const coreXgVersion=experimentalModel?(experimentalModel.server?String(canonicalSnapshot.experimental_version||'server-xg'):'banger-core-v3-xg-share · lokální'):'xG data nejsou dostupná';
 const core31Saved=canonicalSnapshot&&canonicalSnapshot.advanced_away!==null&&canonicalSnapshot.advanced_home!==null&&Number.isFinite(Number(canonicalSnapshot.advanced_away))&&Number.isFinite(Number(canonicalSnapshot.advanced_home));
 const core31Panel='<div style="margin:12px 0;padding:12px;border:1px solid #71eaff77;border-radius:12px;background:#07243c"><b style="color:#8feeff">🚀 CORE 3.1 · SERVEROVÁ PŘEDPOVĚĎ</b>'+
 (core31Saved?'<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px"><div class="metric"><span>Hosté</span><b>'+intelligenceNum(canonicalSnapshot.advanced_away)+'</b></div><div class="metric"><span>Domácí</span><b>'+intelligenceNum(canonicalSnapshot.advanced_home)+'</b></div></div><p class="analysis-small">Verze: '+clean(canonicalSnapshot.advanced_version||'CORE 3.1')+' · posledních 5 zápasů (20 %), sezona a domácí prostředí. Brankáři ani přesilovky nejsou zahrnuté.</p>':'<p class="analysis-small">Pro tento zápas zatím není v centrálním archivu uložená predikce CORE 3.1.</p>')+'</div>';
 const advancedFactors=[];
 const recentAway=bangerRecentForm(ga,ac,5),recentHome=bangerRecentForm(gh,hc,5);
 if(recentAway&&recentHome)advancedFactors.push('Forma posledních pěti zápasů · váha 20 %');
 if(bangerGoalieSamples[0]&&bangerGoalieSamples[1])advancedFactors.push('Brankáři · korekce nejvýše ±4 %');
 if(bangerSpecial[0]&&bangerSpecial[1])advancedFactors.push('Přesilovky a oslabení · korekce nejvýše ±3 %');
 const advancedModel=localIntelligenceModel&&advancedFactors.length?localIntelligenceModel:null;
 // CORE 3.2 preview: match the current projected starter to his own recent boxscore,
 // never substitute a team-wide average or an unrelated former teammate.
 const normalizeGoalieName=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z ]/g,' ').replace(/\s+/g,' ').trim();
 const starterSamples=projected.map((p,i)=>{
   if(!p?.name||!['confirmed','projected'].includes(p.status))return null;
   const target=normalizeGoalieName(p.name);
   const parts=target.split(' ').filter(Boolean);
   const matches=(bangerGoalieSamples[i]?.players||[]).filter(x=>{
     const name=normalizeGoalieName(x.name),tokens=name.split(' ').filter(Boolean);
     return name===target||(parts.length>=2&&tokens.length>=2&&parts[parts.length-1]===tokens[tokens.length-1]&&parts[0][0]===tokens[0][0]);
   });
   return matches.length===1?{...matches[0],status:p.status}:null;
 });
 const core32Base=canonicalSnapshot?.advanced_away!=null&&canonicalSnapshot?.advanced_home!=null?
   {away:Number(canonicalSnapshot.advanced_away),home:Number(canonicalSnapshot.advanced_home)}:coreForecast;
 // Bayesian-style shrinkage: the short-term goalie sample is blended with a neutral
 // 90% save-rate reference; weight is based on shots faced, not arbitrary game count.
 // This is an experimental heuristic, not a calibrated or validated probability.
 const core32Goalies=starterSamples.map((s,i)=>{
   const projectedStarter=projected[i];
   if(!projectedStarter||!['confirmed','projected'].includes(projectedStarter.status)||!s||!Number.isFinite(s.pct)||s.shots<=0)return null;
   const priorShots=120;
   const weight=s.shots/(s.shots+priorShots);
   const adjustedPct=90+(s.pct-90)*weight;
   const confidence=s.shots>=200?'větší vzorek':s.shots>=80?'střední vzorek':'malý vzorek';
   return {...s,weight,adjustedPct,confidence};
 });
 const core32Forecast=core32Base&&[core32Base.away,core32Base.home].every(Number.isFinite)?(()=>{
   const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
   const a=core32Goalies[0],h=core32Goalies[1];
   return {away:clamp(core32Base.away*(h?clamp(1+(90-h.adjustedPct)*.006,.96,1.04):1),.4,6),
     home:clamp(core32Base.home*(a?clamp(1+(90-a.adjustedPct)*.006,.96,1.04):1),.4,6)};
 })():null;
 // CORE 3.3 is deliberately display-only. Never feed it into the official forecast.
 // A current-season summary is NOT valid for backtesting an already played game.
 const core33Eligible=Date.parse(day)>Date.now();
 let core33Season=[];
 if(core33Eligible){
  try{
   const summary=await safe(()=>get('https://api.nhle.com/stats/rest/en/goalie/summary',0),5500);
   if(summary.ok&&Array.isArray(summary.data?.data))core33Season=summary.data.data;
  }catch(e){console.warn('CORE 3.3 goalie season unavailable',e)}
 }
 if(!root.isConnected)return;
 const core33Goalies=projected.map((p,i)=>{
  if(!core33Eligible||!p?.name||!['confirmed','projected'].includes(p.status))return null;
  const target=normalizeGoalieName(p.name);
  const matches=core33Season.filter(g=>normalizeGoalieName(g.goalieFullName)===target&&String(g.teamAbbrevs||'').split(',').includes(i===0?ac:hc));
  if(matches.length!==1)return null;
  const seasonRow=matches[0],seasonPct=normalizeGoalieSavePct(seasonRow);
  const seasonShots=Number(seasonRow.shotsAgainst??seasonRow.shotsAgainstTotal);
  if(seasonPct===null||!Number.isFinite(seasonShots)||seasonShots<1)return null;
  const seasonWeight=seasonShots/(seasonShots+300);
  const seasonBaseline=90+(seasonPct*100-90)*seasonWeight;
  const recent=starterSamples[i];
  const recentWeight=recent&&recent.shots>0?Math.min(.35,recent.shots/(recent.shots+240)):0;
  const blended=seasonBaseline*(1-recentWeight)+(recent?.pct??seasonBaseline)*recentWeight;
  const starterConfidence=p.status==='confirmed'?1:.5;
  return {name:p.name,status:p.status,seasonPct:seasonPct*100,seasonShots,recentPct:recent?.pct??null,recentShots:recent?.shots??0,blended,starterConfidence};
 });
 const core33Forecast=core32Base&&[core32Base.away,core32Base.home].every(Number.isFinite)?(()=>{
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const factor=g=>g?clamp(1+(90-g.blended)*.006*g.starterConfidence,.96,1.04):1;
  return {away:clamp(core32Base.away*factor(core33Goalies[1]),.4,6),home:clamp(core32Base.home*factor(core33Goalies[0]),.4,6)};
 })():null;
 const core33Section='<details class="analyst-fold" style="margin-top:12px"><summary>🧪 BANGER CORE 3.3 <small>Goalie Intelligence · experiment</small></summary><div class="analyst-fold-body">'+
 '<p class="analysis-small">Oddělený testovací model. Sezónní SV% (s korekcí podle počtu střel) a poslední starty; nepotvrzený startér má poloviční váhu. Korekce maximálně ±4 %. Není zapojen do hlavních predikcí ani hodnocení přesnosti.</p>'+
 (!core33Eligible?'<p class="analysis-small">Historický nebo právě probíhající zápas: dnešní sezónní statistiky by mohly obsahovat budoucí data. Výpočet je záměrně vypnutý, dokud nebude k dispozici archiv statistik před zápasem.</p>':
 '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div class="metric"><span>'+clean(ac)+' · očekávané góly</span><b>'+intelligenceNum(core33Forecast?.away)+'</b></div><div class="metric"><span>'+clean(hc)+' · očekávané góly</span><b>'+intelligenceNum(core33Forecast?.home)+'</b></div></div>'+
 [ac,hc].map((code,i)=>'<p class="analysis-small"><b>'+clean(code)+':</b> '+(core33Goalies[i]?clean(core33Goalies[i].name)+' · sezóna '+fmt(core33Goalies[i].seasonPct)+' % ('+core33Goalies[i].seasonShots+' střel) · poslední starty '+(core33Goalies[i].recentPct!=null?fmt(core33Goalies[i].recentPct)+' %':'bez vzorku')+' · model '+fmt(core33Goalies[i].blended)+' % · '+(core33Goalies[i].status==='confirmed'?'potvrzen':'předpokládaný'):'Sezónní data nebo spolehlivé přiřazení startéra chybí; bez korekce')+'</p>').join(''))+
 '<p class="analysis-small">Výsledek zatím není kalibrovaný. K objektivnímu porovnání CORE 3.2 a 3.3 je nutný historický archiv předzápasových vstupů.</p></div></details>';
 const core32Section='<details class="analyst-fold" open style="margin-top:12px"><summary>🧪 BANGER CORE 3.2 <small>Adaptivní brankářský model</small></summary><div class="analyst-fold-body">'+
 '<p class="analysis-small">Testovací výpočet v prohlížeči. Základ tvoří uložený CORE 3.1, případně CORE 3.0. Krátký brankářský vzorek se opatrně kombinuje s neutrální referencí SV% 90 % (váha = střely / (střely + 120)). Nejde o kalibrovanou předpověď.</p>'+
 '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div class="metric"><span>'+clean(ac)+' · očekávané góly</span><b>'+intelligenceNum(core32Forecast?.away)+'</b></div><div class="metric"><span>'+clean(hc)+' · očekávané góly</span><b>'+intelligenceNum(core32Forecast?.home)+'</b></div></div>'+
 [ac,hc].map((code,i)=>'<p class="analysis-small"><b>'+clean(code)+':</b> '+clean(projected[i]?.name||'Start neověřen')+' · '+(core32Goalies[i]?'SV% '+fmt(core32Goalies[i].pct)+' % · '+core32Goalies[i].starts+' startů · '+core32Goalies[i].shots+' střel · váha vzorku '+fmt(core32Goalies[i].weight*100)+' % · '+core32Goalies[i].confidence:'bez spolehlivě spárovaných statistik; neutrální brankářská korekce')+'</p>').join('')+
 '<p class="analysis-small">'+(core32Forecast?'Korekce jednotlivých brankářů je maximálně ±4 %. Při chybějících údajích zůstává základní týmový odhad. Zlepšení přesnosti zatím nebylo prokázáno.':'Chybí základní týmové statistiky pro číselnou predikci.')+'</p></div></details>';
 const advancedSection='<details style="margin-top:12px;border-top:1px solid #54eaff44;padding-top:12px"><summary style="cursor:pointer;color:#8feeff;font-weight:700">🔬 Rozšířený model · forma, brankáři a speciální týmy</summary>'+
 '<p class="analysis-small">Experimentální výpočet přímo v aplikaci. Není součástí uložené serverové předpovědi ani hodnocení přesnosti. Využívá pouze dostupná data.</p>'+
 (advancedModel?'<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px"><div class="metric"><span>Hosté · rozšířený model</span><b>'+intelligenceNum(advancedModel.away)+'</b></div><div class="metric"><span>Domácí · rozšířený model</span><b>'+intelligenceNum(advancedModel.home)+'</b></div></div>':'<p class="analysis-small">Zatím nejsou dostupná dostatečná doplňková data. Zůstává základní CORE 3.0.</p>')+
 '<p class="analysis-small"><b>Započtené faktory:</b> '+(advancedFactors.length?advancedFactors.map(clean).join(' · '):'žádné doplňkové faktory')+'</p>'+
 '<p class="analysis-small">Základní výpočet vždy zahrnuje sezonní góly a domácí prostředí. Brankářská statistika není potvrzením dnešního startujícího brankáře.</p></details>';
 const corePanel='<section id="banger-core-3" class="analysis-section" style="margin:14px 0;border:1px solid #54eaff;border-radius:18px;padding:17px;background:linear-gradient(145deg,#0b3655,#08152e);box-shadow:0 0 24px #21cfff2b">'+
 '<div style="font-size:11px;letter-spacing:2px;color:#71eaff;font-weight:800">BANGER CORE · PŘEDPOVĚĎ ZÁPASU</div>'+
 '<h3 style="margin:7px 0 5px">🏒 '+clean(ac)+' vs '+clean(hc)+'</h3>'+
 '<p class="analysis-small" style="margin:0 0 12px">'+clean(coreSource)+'</p>'+
 '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">'+
 '<div class="metric"><span>Očekávané góly · hosté</span><b>'+intelligenceNum(intelligenceModel?.away)+'</b></div>'+
 '<div class="metric"><span>Očekávané góly · domácí</span><b>'+intelligenceNum(intelligenceModel?.home)+'</b></div>'+
 '<div class="metric"><span>xG model · hosté</span><b>'+intelligenceNum(experimentalModel?.away)+'</b></div>'+
 '<div class="metric"><span>xG model · domácí</span><b>'+intelligenceNum(experimentalModel?.home)+'</b></div></div>'+
 core31Panel+core32Section+core33Section+
 '<details style="margin-top:12px"><summary style="cursor:pointer;color:#8feeff;font-weight:700">⚙️ Verze modelu a započtené faktory</summary>'+
 '<p class="analysis-small">Základ: '+clean(coreVersion)+'<br>Varianta xG: '+clean(coreXgVersion)+'</p>'+
 '<p class="analysis-small">Základní CORE v3 používá sezonní góly, inkasované branky a korekci domácího prostředí ±1,5 %. xG varianta přidává podíl xG při 5v5 (korekce maximálně ±8 %). Brankáři, forma a speciální týmy jsou zatím kontextové údaje mimo společný model.</p>'+
 '</details>'+advancedSection+'</section>';
 const intelligencePanel='<section class="analysis-section" style="border:1px solid rgba(89,210,249,.5);border-radius:18px;padding:16px;margin:14px 0;background:linear-gradient(145deg,rgba(8,37,69,.96),rgba(10,25,50,.97))">'+
 '<div style="font-size:12px;letter-spacing:1.5px;color:#67e4ff">BANGER ANALYST 2.0 · MATCH INTELLIGENCE</div><h3 style="margin:8px 0 4px">Přehled zápasu na jednom místě</h3>'+
 '<p class="analysis-small">'+clean(ac)+' (hosté) vs '+clean(hc)+' (domácí) · '+clean(day)+'</p>'+
 '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:14px 0">'+
 '<div style="padding:12px;border-radius:12px;background:rgba(58,166,208,.12)"><small>Očekávané góly hostů</small><div style="font-size:27px;font-weight:800;color:#80e5ff">'+intelligenceNum(intelligenceModel?.away)+'</div></div>'+
 '<div style="padding:12px;border-radius:12px;background:rgba(235,158,97,.12)"><small>Očekávané góly domácích</small><div style="font-size:27px;font-weight:800;color:#ffd09a">'+intelligenceNum(intelligenceModel?.home)+'</div></div></div>'+
 '<p class="analysis-small">Orientační model, nikoliv kalibrovaná pravděpodobnost výsledku. '+(intelligenceModel?(canonicalSnapshot?'Zdroj: neměnná předzápasová predikce uložená na serveru.':'BANGER CORE v3: sezonní góly, domácí prostředí a volitelná xG korekce. Pokročilé faktory jsou zobrazeny zvlášť.'):'Chybí potřebné sezonní údaje.')+'</p>'+
 '<details class="analyst-fold" open><summary>📊 Přímé srovnání týmů <small>Sezona a forma</small></summary><div class="analyst-fold-body">'+
 intelligenceMetric('Vstřelené góly / zápas',intelligenceNum(af),intelligenceNum(hf),'Sezonní průměr')+
 intelligenceMetric('Inkasované góly / zápas',intelligenceNum(aa),intelligenceNum(ha),'Nižší je lepší')+
 intelligenceMetric('Bodová úspěšnost',ap==null?'—':pct(ap),hp==null?'—':pct(hp),'Podíl získaných bodů')+
 intelligenceMetric('Střely / zápas · posledních 5',intelligenceNum(bangerSamples[0]?.shots),intelligenceNum(bangerSamples[1]?.shots),'Pouze dostupné boxscore')+
 intelligenceMetric('Hity / zápas · posledních 5',intelligenceNum(bangerSamples[0]?.hits),intelligenceNum(bangerSamples[1]?.hits),'Pouze dostupné boxscore')+
 intelligenceMetric('Bloky / zápas · posledních 5',intelligenceNum(bangerSamples[0]?.blocks),intelligenceNum(bangerSamples[1]?.blocks),'Pouze dostupné boxscore')+
 mpComparison+
 '</div></details>'+experimentalSection+
 goalieCenterSection+
 '<details class="analyst-fold" open><summary>🥅 Brankáři, únava a sestavy <small>Aktuální kontext</small></summary><div class="analyst-fold-body">'+
 '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">'+intelligenceGoalie+'</div>'+
 intelligenceMetric('Dny od posledního utkání',intelligenceRestDays[0]??'—',intelligenceRestDays[1]??'—','1 den = utkání předchozí kalendářní den')+
 intelligenceMetric('Výhry · posledních 5',intelligenceRecent[0]?.wins??'—',intelligenceRecent[1]?.wins??'—','Pouze dostupné dokončené zápasy')+
 '<p class="analysis-small">'+(intelligenceRestDays.some(x=>x===1)?'⚠ Minimálně jeden tým hrál předchozí den. Zvaž možné zatížení, jeho dopad není kvantifikován.':'Back-to-back není podle dostupných termínů potvrzeno.')+'</p>'+
 '<p class="analysis-small">Absence, kompletní sestavy, vzdálenost cestování a GSAx nejsou v tomto panelu ověřeny; nejsou proto zahrnuty jako potvrzené faktory.</p>'+
 '</div></details>'+
 '<p class="analysis-small">Datová transparentnost: týmové průměry = NHL tabulka; střely/hity/bloky = dostupné boxscore; brankáři = aktuální projekce; xG/Corsi/Fenwick = MoneyPuck, pokud jsou data dostupná.</p></section>';
 const projectedSnapshot=(()=>{
  const model=bangerWeightedForecast();
  const numeric=v=>v===null||v===undefined||v===''||!Number.isFinite(Number(v))?null:Number(v);
  const awaySample=bangerSamples[0],homeSample=bangerSamples[1];
  const shotsForecast=(own,opponent)=>{
   if(!own||!opponent||!Number.isFinite(own.shots)||!Number.isFinite(opponent.shotsAgainst))return null;
   // Transparent first-version heuristic: 65% own recent shots + 35% opponent recent shots allowed.
   return Math.round((0.65*own.shots+0.35*opponent.shotsAgainst)*10)/10;
  };
  return {gameId:String(id),away:ac,home:hc,goals:model?{away:numeric(model.away),home:numeric(model.home)}:null,
    shots:{away:shotsForecast(awaySample,homeSample),home:shotsForecast(homeSample,awaySample)},
    shotInputs:{awayFor:numeric(awaySample?.shots),homeFor:numeric(homeSample?.shots),awayAgainst:numeric(awaySample?.shotsAgainst),homeAgainst:numeric(homeSample?.shotsAgainst)},
    shotsModel:'shots-v1-65-35',shotsMethod:'65 % vlastní střely z posledních utkání + 35 % střely povolené soupeřem',
    penaltyMinutes:{away:numeric(bangerSamples[0]?.penaltyMinutes),home:numeric(bangerSamples[1]?.penaltyMinutes)},
    sampleGames:{away:numeric(bangerSamples[0]?.n),home:numeric(bangerSamples[1]?.n)}};
 })();
 const expert='<details class="analyst-fold analyst-expert-report" data-banger-projections="'+encodeURIComponent(JSON.stringify(projectedSnapshot))+'"><summary>📝 BANGER EXPERT REPORT <small>Podrobná česká analýza</small></summary><div class="analyst-fold-body"><p class="analysis-small">Automatický datový rozbor · '+clean(ac)+' vs '+clean(hc)+' · '+clean(day)+'</p>'+expertGoalieSection+seasonPlayerSection+playerFormSection+narrative.join('')+'<p class="analysis-small">Založeno na dostupných NHL datech. Nejde o generativní AI, kalibrovanou predikci ani potvrzené informace o sestavách.</p></div></details>';
 if(extraRoot&&extraRoot.isConnected){
  extraRoot.insertAdjacentHTML('afterbegin',corePanel+intelligencePanel+expert);
  // UX step 3: one primary match summary, deeper analysis on demand.
  // Reuses existing model numbers; never synthesizes new forecasts.
  const uxSummary=document.createElement('section');
  uxSummary.className='banger-match-overview';
  uxSummary.setAttribute('aria-label','Rychlý přehled zápasu');
  const uxAway=Number(intelligenceModel?.away),uxHome=Number(intelligenceModel?.home);
  const uxValid=Number.isFinite(uxAway)&&Number.isFinite(uxHome)&&intelligenceModel?.away!=null&&intelligenceModel?.home!=null;
  const uxLead=uxValid?(Math.abs(uxAway-uxHome)<0.15?'Model očekává vyrovnaný zápas.':('Mírně vyšší očekávaný počet gólů: '+(uxAway>uxHome?ac:hc)+'.')):'Pro tento zápas zatím není dostupná kompletní predikce.';
  uxSummary.innerHTML='<div class="banger-match-eyebrow">RYCHLÝ PŘEHLED ZÁPASU</div>'+
   '<h3>'+clean(ac)+' <span>vs</span> '+clean(hc)+'</h3>'+
   '<p class="banger-match-date">'+clean(day)+' · hosté vlevo, domácí vpravo</p>'+
   '<div class="banger-match-score"><div><small>'+clean(ac)+'</small><strong>'+(uxValid?intelligenceNum(uxAway):'—')+'</strong><small>očekávané góly</small></div><span class="banger-match-score-sep">:</span><div><small>'+clean(hc)+'</small><strong>'+(uxValid?intelligenceNum(uxHome):'—')+'</strong><small>očekávané góly</small></div></div>'+
   '<p class="banger-match-lead">'+clean(uxLead)+'</p>'+
   '<p class="banger-match-note">Jde o modelový odhad, nikoliv skutečné skóre ani zaručený výsledek.</p>'+
   '<div class="banger-match-actions"><button type="button" data-banger-focus="core">Proč taková predikce?</button><button type="button" data-banger-focus="report">Podrobný report</button></div>';
  extraRoot.insertAdjacentElement('afterbegin',uxSummary);
  const coreSection=extraRoot.querySelector('#banger-core-3');
  const overviewSection=extraRoot.querySelector('.analysis-section:not(#banger-core-3):not(#banger-prediction-hub)');
  if(coreSection&&overviewSection){
    // The summary is first, model explanation second, secondary intelligence third.
    uxSummary.insertAdjacentElement('afterend',coreSection);
    coreSection.insertAdjacentElement('afterend',overviewSection);
  }
  // Keep the expert narrative directly under the quick match verdict, ahead of
  // the technical model cards and supporting statistics. Preserve every section.
  const leadExpertReport=extraRoot.querySelector('.analyst-expert-report');
  if(leadExpertReport){
    uxSummary.insertAdjacentElement('afterend',leadExpertReport);
    const expertSummary=leadExpertReport.querySelector(':scope > summary');
    if(expertSummary){
      expertSummary.setAttribute('aria-label','Podrobný expertní rozbor zápasu');
    }
  }
  uxSummary.querySelectorAll('[data-banger-focus]').forEach(button=>button.addEventListener('click',()=>{
    const target=button.dataset.bangerFocus==='core'?coreSection:extraRoot.querySelector('.analyst-expert-report');
    if(!target)return;
    if(target.tagName==='DETAILS')target.open=true;
    target.scrollIntoView({behavior:'smooth',block:'start'});
  }));

  // Expert report UX: group the long narrative into readable, independently expandable chapters.
  // Presentation only: all existing report facts and model calculations remain unchanged.
  const report=extraRoot.querySelector('.analyst-expert-report');
  const reportBody=report?.querySelector('.analyst-fold-body');
  if(reportBody&&!reportBody.dataset.chaptersReady){
    reportBody.dataset.chaptersReady='1';
    const headingNodes=[...reportBody.children].filter(el=>el.tagName==='H4');
    const chapters=[];
    for(const heading of headingNodes){
      const paragraph=heading.nextElementSibling;
      if(!paragraph||paragraph.tagName!=='P')continue;
      const chapter=document.createElement('details');
      chapter.className='banger-report-chapter';
      chapter.open=chapters.length<2;
      const summary=document.createElement('summary');
      const title=document.createElement('span');
      title.textContent=heading.textContent||'Analýza';
      summary.appendChild(title);
      chapter.appendChild(summary);
      const content=document.createElement('div');
      content.className='banger-report-chapter-body';
      paragraph.parentNode.insertBefore(chapter,heading);
      content.appendChild(paragraph);
      chapter.appendChild(content);
      heading.remove();
      chapters.push(chapter);
    }
    if(chapters.length){
      const controls=document.createElement('div');
      controls.className='banger-report-controls';
      const label=document.createElement('p');
      label.textContent='Přehled kapitol · rozklikni jen oblast, která tě zajímá.';
      controls.appendChild(label);
      const all=document.createElement('button');
      all.type='button';all.textContent='Rozbalit vše';
      const none=document.createElement('button');
      none.type='button';none.textContent='Sbalit kapitoly';
      all.addEventListener('click',()=>chapters.forEach(ch=>ch.open=true));
      none.addEventListener('click',()=>chapters.forEach(ch=>ch.open=false));
      controls.append(all,none);
      const first=chapters[0];
      reportBody.insertBefore(controls,first);
    }
  }

  let saved=[];
  try{const parsed=JSON.parse(localStorage.getItem('banger-prediction-tracker-v1')||'[]');if(Array.isArray(parsed))saved=parsed.filter(x=>x&&x.id&&Number.isFinite(x.away)&&Number.isFinite(x.home)).slice(-150)}catch(e){}
  const evaluated=saved.filter(x=>x.status==='final');
  const rated=evaluated.filter(x=>typeof x.correctSide==='boolean');
  const successes=rated.filter(x=>x.correctSide).length;
  const avgErr=evaluated.length?evaluated.reduce((sum,x)=>sum+(Number(x.goalError)||0),0)/evaluated.length:null;
  const pendingCount=saved.filter(x=>x.status==='pending').length;
  const paired=evaluated.filter(x=>Number.isFinite(x.experimentalAway)&&Number.isFinite(x.experimentalHome));
  const mae=(rows,a,b)=>rows.length?rows.reduce((sum,x)=>sum+Math.abs(x[a]-x.actualAway)+Math.abs(x[b]-x.actualHome),0)/(2*rows.length):null;
  const baselineMae=mae(paired,'away','home'),experimentalMae=mae(paired,'experimentalAway','experimentalHome');
  const modelComparison='<div style="padding:12px;border:1px solid rgba(98,213,255,.35);border-radius:12px;margin:12px 0"><b>🧪 Srovnání na stejných zápasech</b><p>Společný vzorek: <b>'+paired.length+'</b> dokončených utkání s oběma předzápasovými predikcemi.</p>'+
   (paired.length?'Průměrná absolutní chyba na tým: původní model <b>'+fmt(baselineMae)+'</b> gólu · xG model <b>'+fmt(experimentalMae)+'</b> gólu.':'Zatím nemáme dokončené zápasy se záznamem obou modelů. Nezobrazujeme smyšlené výsledky.')+
   '<p class="analysis-small">Nižší chyba je lepší. Ukládáme první předzápasovou predikci; historické hodnoty nedopočítáváme zpětně. Vzorek je uložen pouze v tomto prohlížeči.</p></div>';
  const trackerRows=saved.slice().sort((a,b)=>String(b.day).localeCompare(String(a.day))).slice(0,30).map(x=>{
   const done=x.status==='final';
   const statusText=done?'✓ Vyhodnoceno':'◷ Čeká na výsledek';
   const actual=done?'<div style="margin-top:9px;font-size:13px;color:#bcebdc">Skutečný výsledek <b>'+clean(x.actualAway)+' : '+clean(x.actualHome)+'</b></div>':'';
   const comparison=done?'<div style="margin-top:5px;font-size:12px;opacity:.8">Odchylka '+fmt(x.goalError)+' gólu · '+(x.correctSide===null?'Směr nelze hodnotit':x.correctSide?'Správný směr':'Nesprávný směr')+'</div>':'';
   return '<article style="min-width:0;padding:14px;margin:10px 0;border:1px solid rgba(74,204,244,.4);border-radius:16px;background:linear-gradient(135deg,rgba(18,60,99,.85),rgba(7,23,45,.85));box-shadow:inset 0 1px 0 rgba(255,255,255,.08)">'+
    '<div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center;font-size:12px;color:#a7c6df"><span>'+clean(x.day)+'</span><span>'+statusText+'</span></div>'+
    '<div style="margin-top:12px;font-size:19px;font-weight:800;letter-spacing:.4px;color:#f2fbff">'+clean(x.ac)+' <span style="color:#54d7ff">vs</span> '+clean(x.hc)+'</div>'+
    (Number.isFinite(x.experimentalAway)&&Number.isFinite(x.experimentalHome)?'<div style="margin-top:7px;font-size:12px;color:#b4e9e4">xG model '+fmt(x.experimentalAway)+' : '+fmt(x.experimentalHome)+'</div>':'')+
    '<div style="margin-top:9px;font-size:14px">Predikce <strong style="color:#67e6ff;font-size:19px">'+fmt(x.away)+' : '+fmt(x.home)+'</strong></div>'+actual+comparison+'</article>';
  }).join('');
  const trackerPanel='<details class="analyst-fold analyst-tracker-panel" open><summary>📊 BANGER PREDICTION TRACKER <small>Historie předpovědí</small></summary><div class="analyst-fold-body">'+
   '<p><b>'+saved.length+'</b> uložených · <b>'+evaluated.length+'</b> vyhodnocených · <b>'+pendingCount+'</b> čekajících</p>'+
   '<p>Úspěšnost směru gólové převahy: '+(rated.length?successes+' / '+rated.length+' ('+fmt(100*successes/rated.length)+' %)':'zatím bez vyhodnocených srovnatelných zápasů')+'.'+(avgErr===null?'':' Průměrná absolutní odchylka obou skóre: '+fmt(avgErr)+' gólu.')+'</p>'+
   modelComparison+
   (trackerRows?'<div class="banger-tracker-cards" style="min-width:0">'+trackerRows+'</div>':'<p>Historie je zatím prázdná. Otevři Analyst nadcházejícího zápasu, aby se uložila první predikce.</p>')+
   '<p class="analysis-small">Zobrazeno nejvýše 30 posledních záznamů. Data jsou uložena jen v tomto prohlížeči; nejsou synchronizována mezi zařízeními. Predikce se neukládají zpětně.</p></div></details>';
  extraRoot.insertAdjacentHTML('afterbegin',trackerPanel);

  // Central archive is read-only in the browser. Trusted server-side publishing
  // is a separate step; never grant anonymous clients INSERT/UPDATE access.
  // Server snapshots are the canonical pre-game comparison; never rewrite them from the browser.
  // Unified prediction hub: one visible entry point for server accuracy, archive and local history.
  // Keep local history clearly labeled; it is not synced with Supabase.
  const hubBuildStarted=performance.now();
  const predictionHub=document.createElement('section');
  predictionHub.id='banger-prediction-hub';
  predictionHub.className='analysis-section';
  predictionHub.style.cssText='margin:14px 0;padding:14px;border:1px solid rgba(84,234,255,.65);border-radius:18px;background:linear-gradient(145deg,#0a2946,#08182e);box-shadow:0 0 24px #21cfff18';
  predictionHub.innerHTML='<div id="bangerPredictionHubContent"></div>';
  extraRoot.insertAdjacentElement('afterbegin',predictionHub);
  const predictionHubContent=predictionHub.querySelector('#bangerPredictionHubContent');
  const hubBuildMs=Math.round(performance.now()-hubBuildStarted);
  const hubStarted=performance.now();
  const hubMetrics={};
  const hubMark=(name,ok=true)=>{hubMetrics[name]={seconds:((performance.now()-hubStarted)/1000).toFixed(2),ok};hubRenderMetrics()};
  const hubRenderMetrics=()=>{const slot=predictionHub.querySelector('#bangerHubTimings');if(!slot)return;slot.innerHTML=Object.entries(hubMetrics).map(([name,v])=>'<p class="analysis-small">'+name+': <b>'+v.seconds+' s</b> · '+(v.ok?'načteno':'chyba')+'</p>').join('')||'<p class="analysis-small">Čekám na odpovědi…</p>'};
  const hubDiagnostics=document.createElement('details');hubDiagnostics.className='analyst-fold';hubDiagnostics.innerHTML='<summary>⏱️ Rychlost predikčního centra <small>Samostatné měření</small></summary><div class="analyst-fold-body" id="bangerHubTimings"><p class="analysis-small">Čekám na odpovědi…</p></div>';
  predictionHubContent.appendChild(hubDiagnostics);
  hubMark('Sestavení panelu v prohlížeči ('+hubBuildMs+' ms)');
  // UX 4.1: quick section navigator for the long match analysis.
  // Built from the already rendered panels, so it does not alter NHL data or predictions.
  const uxAnalystNav=document.createElement('nav');
  uxAnalystNav.className='ux-section-jump';
  uxAnalystNav.setAttribute('aria-label','Rychlá navigace v analýze');
  const uxAnalystDestinations=[
    ['🎯 Předpověď','forecast'],
    ['📊 Statistiky','stats'],
    ['📝 Podrobný rozbor','report'],
    ['⚙️ Archiv a nástroje','tools']
  ];
  uxAnalystNav.innerHTML=uxAnalystDestinations.map(([label,key])=>'<button type="button" data-ux-jump="'+key+'">'+label+'</button>').join('');
  uxAnalystNav.addEventListener('click',event=>{
    const button=event.target.closest('[data-ux-jump]');
    if(!button)return;
    const key=button.dataset.uxJump;
    let target=null;
    if(key==='forecast')target=card.querySelector('#banger-core-3')||card.querySelector('#banger-prediction-hub');
    if(key==='stats')target=[...extraRoot.querySelectorAll('.analyst-fold')].find(el=>/Forma|Srovnání/i.test(el.querySelector('summary')?.textContent||''))||[...extraRoot.querySelectorAll('.analyst-fold')].find(el=>/GOALIE MODULE|Brankáři a sestavy/i.test(el.querySelector('summary')?.textContent||''))||extraRoot.querySelector('.analysis-section');
    if(key==='report')target=extraRoot.querySelector('.analyst-expert-report')||[...extraRoot.querySelectorAll('.analyst-fold')].find(el=>/Scénáře zápasu/i.test(el.querySelector('summary')?.textContent||''));
    if(key==='tools')target=card.querySelector('.banger-advanced-panel');
    if(!target)return;
    const drawer=target.closest('.analyst-extras-drawer');
    if(drawer)drawer.open=true;
    let parent=target.parentElement;
    while(parent&&parent!==card){if(parent.tagName==='DETAILS')parent.open=true;parent=parent.parentElement}
    if(target.tagName==='DETAILS')target.open=true;
    uxAnalystNav.querySelectorAll('[data-ux-jump]').forEach(el=>el.setAttribute('aria-pressed',String(el===button)));
    target.scrollIntoView({behavior:'smooth',block:'start'});
  });
  // Navigation belongs above the collapsed secondary report, not hidden inside it.
  const analystDrawer=extraRoot.closest('.analyst-extras-drawer');
  if(analystDrawer&&analystDrawer.parentElement){
    analystDrawer.parentElement.insertBefore(uxAnalystNav,analystDrawer);
  }else{
    extraRoot.insertAdjacentElement('afterbegin',uxAnalystNav);
  }

  const localTracker=extraRoot.querySelector('.analyst-tracker-panel');
  if(localTracker){
    const summary=localTracker.querySelector('summary');
    if(summary)summary.innerHTML='📱 Historie v tomto zařízení <small>Lokální tracker · nesynchronizuje se</small>';
    localTracker.open=false;
    predictionHubContent.appendChild(localTracker);
  }
  const accuracyPanel=document.createElement('section');
  accuracyPanel.className='analyst-accuracy-panel';
  accuracyPanel.innerHTML='<details class="analyst-fold" open><summary>📊 Výsledky modelů <small>Dokončené zápasy NHL</small></summary><div class="analyst-fold-body"><p id="bangerAccuracyStatus">Načítám výsledky…</p><div id="bangerAccuracyStats" class="metrics"></div><div id="bangerAccuracyComparison"></div><details style="margin-top:12px"><summary style="cursor:pointer;color:#9bbdd3">ℹ️ Jak číst statistiky</summary><p class="analysis-small">MAE = průměrná absolutní chyba očekávaných gólů na tým. Nižší je lepší. Porovnáváme pouze stejné zápasy s oběma předzápasovými predikcemi. Vyhodnocujeme konečné skóre NHL.</p></details></div></details>';
  predictionHubContent.insertBefore(accuracyPanel,predictionHubContent.firstChild);
  (async()=>{
    const label=accuracyPanel.querySelector('#bangerAccuracyStatus');
    const metrics=accuracyPanel.querySelector('#bangerAccuracyStats');
    const comparison=accuracyPanel.querySelector('#bangerAccuracyComparison');
    try{
      const endpoint='https://xxwqeiuyislnoxsmjuul.supabase.co/rest/v1/nhl_prediction_archive?select=game_id,game_date,away_team,home_team,baseline_away,baseline_home,experimental_away,experimental_home,model_version,experimental_version,advanced_away,advanced_home,advanced_version,advanced_factors,goalie32_away,goalie32_home,goalie32_version,goalie32_factors,special33_away,special33_home,special33_version,special33_factors,predicted_at,advanced_predicted_at,goalie32_predicted_at,special33_predicted_at,xg4_away,xg4_home,xg4_version,xg4_factors,xg4_predicted_at,core40_away,core40_home,core40_version,core40_factors,core40_predicted_at,core41_away,core41_home,core41_version,core41_factors,core41_predicted_at,core42_away,core42_home,core42_version,core42_factors,core42_predicted_at,status,actual_away,actual_home';
      const rows=await bangerFetchCompleteArchive(endpoint,{
        headers:{apikey:'sb_publishable_SfeHMIvUkYTuD3jCrWub8w_fPIY0B-G'},signal:AbortSignal.timeout(9000),sortKeys:['game_id']
      });
      rows.sort((a,b)=>String(b.game_date).localeCompare(String(a.game_date))||Number(b.game_id)-Number(a.game_id));
      hubMark('Kompletní archiv modelů ('+rows.length+' zápasů)');
      window.bangerEngineLabArchive=rows;
      window.dispatchEvent(new CustomEvent('banger-engine-lab-archive',{detail:{count:rows.length}}));
      const valid=rows.filter(x=>x.status==='final'&&[x.actual_away,x.actual_home,x.baseline_away,x.baseline_home].every(v=>v!==null&&Number.isFinite(Number(v))));
      const available=(x,a,h)=>x[a]!==null&&x[h]!==null&&Number.isFinite(Number(x[a]))&&Number.isFinite(Number(x[h]));
      const paired=valid.filter(x=>available(x,'experimental_away','experimental_home'));
      const advanced=valid.filter(x=>available(x,'advanced_away','advanced_home'));
      const triple=valid.filter(x=>available(x,'experimental_away','experimental_home')&&available(x,'advanced_away','advanced_home'));
      const quadruple=triple.filter(x=>available(x,'goalie32_away','goalie32_home'));
      const quintuple=quadruple.filter(x=>available(x,'special33_away','special33_home'));

      const mae=(data,a,h)=>data.length?data.reduce((s,x)=>s+Math.abs(Number(x[a])-Number(x.actual_away))+Math.abs(Number(x[h])-Number(x.actual_home)),0)/(2*data.length):null;
      const wins=(data,a,h)=>data.filter(x=>Math.sign(Number(x[a])-Number(x[h]))===Math.sign(Number(x.actual_away)-Number(x.actual_home))).length;
      const fmtNum=v=>v===null?'—':v.toFixed(3);
      label.textContent='Dokončeno '+valid.length+' z '+rows.length+' zápasů · CORE 3.1 u '+rows.filter(x=>available(x,'advanced_away','advanced_home')).length+' záznamů';
      metrics.innerHTML='<div class="metric"><b>'+valid.length+'</b><span>Dokončené zápasy</span></div><div class="metric"><b>'+fmtNum(mae(valid,'baseline_away','baseline_home'))+'</b><span>MAE základního modelu</span></div><div class="metric"><b>'+fmtNum(mae(advanced,'advanced_away','advanced_home'))+'</b><span>MAE CORE 3.1</span></div>';
      comparison.innerHTML='<div class="toolbar" style="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0"><button type="button" class="btn active" data-model="base">CORE 3.0</button><button type="button" class="btn" data-model="xg">xG</button><button type="button" class="btn" data-model="advanced">CORE 3.1</button><button type="button" class="btn" data-model="goalie32">CORE 3.2</button><button type="button" class="btn" data-model="special33">CORE 3.3 🧪</button></div><div id="bangerAccuracySelected"></div>';
      const selected=comparison.querySelector('#bangerAccuracySelected');
      const specs={base:['CORE 3.0','baseline_away','baseline_home'],xg:['xG','experimental_away','experimental_home'],advanced:['CORE 3.1','advanced_away','advanced_home'],goalie32:['CORE 3.2','goalie32_away','goalie32_home'],special33:['CORE 3.3 · speciální týmy (experiment)','special33_away','special33_home']};
      const showModel=model=>{
        comparison.querySelectorAll('[data-model]').forEach(btn=>btn.classList.toggle('active',btn.dataset.model===model));
        const [name,a,h]=specs[model];
        const data=valid.filter(x=>available(x,a,h));
        if(!data.length){selected.textContent='Model '+name+' zatím nemá dokončené zápasy. Přesnost vyhodnotíme až po dohrání.';return}
        const common=triple.length?'<p class="analysis-small">Společný vzorek všech tří modelů: '+triple.length+' zápasů. MAE CORE 3.0 '+fmtNum(mae(triple,'baseline_away','baseline_home'))+' · xG '+fmtNum(mae(triple,'experimental_away','experimental_home'))+' · CORE 3.1 '+fmtNum(mae(triple,'advanced_away','advanced_home'))+'.</p>':'<p class="analysis-small">Zatím není společný dokončený vzorek všech tří modelů.</p>';
        selected.innerHTML='<p><b>'+name+'</b> · MAE '+fmtNum(mae(data,a,h))+' · správná strana výsledku '+wins(data,a,h)+'/'+data.length+'</p>'+common;
      };
      comparison.querySelectorAll('[data-model]').forEach(btn=>btn.addEventListener('click',()=>showModel(btn.dataset.model)));
      showModel('advanced');
      const ranking=document.createElement('div');
      ranking.style.cssText='margin:16px 0;padding:12px;border:1px solid #56d8ff55;border-radius:12px';
      const recent=document.createElement('div');
      recent.style.cssText='margin:14px 0';
      comparison.insertAdjacentElement('afterend',ranking);
      ranking.insertAdjacentElement('afterend',recent);
      const models=[['CORE 3.0','baseline_away','baseline_home'],['xG','experimental_away','experimental_home'],['CORE 3.1','advanced_away','advanced_home'],['CORE 3.2','goalie32_away','goalie32_home'],['CORE 3.3','special33_away','special33_home']];
      if(quintuple.length){
        const ranked=models.map(([name,a,h])=>({name,score:mae(quintuple,a,h),correct:wins(quintuple,a,h)})).sort((a,b)=>a.score-b.score);
        ranking.innerHTML='<h4 style="margin:0 0 8px">🏆 Žebříček přesnosti modelů</h4><p class="analysis-small">Všech pět modelů na stejných '+quintuple.length+' dokončených zápasech. Nižší MAE znamená přesnější odhad počtu gólů. Procenta ukazují správně předpovězenou stranu výsledku, nikoli jistotu dalších predikcí.</p>'+
          ranked.map((m,i)=>'<div style="margin:10px 0;padding:10px;border-radius:12px;background:#102b43;border:1px solid #34617b"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>'+(i+1)+'. '+m.name+'</b><strong>MAE '+fmtNum(m.score)+'</strong></div><div style="font-size:12px;color:#b9d7e8;margin:6px 0">Správná strana výsledku: '+m.correct+' / '+quintuple.length+' · '+Math.round(100*m.correct/quintuple.length)+' %</div><div style="height:7px;border-radius:8px;background:#284459;overflow:hidden"><div style="width:'+Math.round(100*m.correct/quintuple.length)+'%;height:100%;background:linear-gradient(90deg,#38c9ed,#6af2bf)"></div></div></div>').join('');
      }else{
        ranking.innerHTML='<h4 style="margin:0 0 8px">🏆 Žebříček přesnosti modelů</h4><p class="analysis-small">Čekáme na dokončené zápasy se všemi pěti předzápasovými predikcemi. Pořadí zatím neurčujeme.</p>';
      }
      const escapeHtml=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
      const last=valid.slice().sort((a,b)=>String(b.game_date).localeCompare(String(a.game_date))).slice(0,8);
      recent.innerHTML='<details class="analyst-fold"><summary>📋 Poslední vyhodnocené zápasy <small>'+valid.length+' dokončených · posledních '+last.length+'</small></summary><div class="analyst-fold-body">'+
       (last.length?last.map(x=>{
         const actual=Number(x.actual_away)+' : '+Number(x.actual_home);
         const detail=models.filter(([,a,h])=>available(x,a,h)).map(([name,a,h])=>{
           const err=(Math.abs(Number(x[a])-Number(x.actual_away))+Math.abs(Number(x[h])-Number(x.actual_home)))/2;
           return '<div style="margin:5px 0">'+name+': '+fmtNum(Number(x[a]))+' : '+fmtNum(Number(x[h]))+' · MAE zápasu '+fmtNum(err)+'</div>';
         }).join('');
         return '<div style="padding:10px 0;border-bottom:1px solid #ffffff20"><b>'+escapeHtml(x.game_date)+' · '+escapeHtml(x.away_team)+' – '+escapeHtml(x.home_team)+'</b><div>Skutečný výsledek: <b>'+actual+'</b></div><div class="analysis-small">'+detail+'</div></div>';
       }).join(''):'<p>Žádný zápas zatím nemá potvrzený konečný výsledek v centrálním archivu.</p>')+'</div></details>';

    }catch(e){hubMark('Kompletní archiv modelů',false);label.textContent='Přesnost nyní nelze načíst: '+e.message}
  })();
  const archiveContainer=document.createElement('div');
  archiveContainer.className='analyst-fold-body';
  archiveContainer.innerHTML='<details class="analyst-fold"><summary>☁️ Serverový archiv <small>Supabase · sdílená historie</small></summary><div class="analyst-fold-body"><p id="bangerCentralStatus">Načítám centrální archiv…</p><div id="bangerCentralRows"></div><p class="analysis-small">Serverový archiv je pouze pro čtení a synchronizuje se mezi zařízeními. Lokální historie níže zůstává pouze v tomto prohlížeči.</p></div></details>';
  predictionHubContent.insertBefore(archiveContainer,predictionHubContent.firstChild);
  (async()=>{
   const status=archiveContainer.querySelector('#bangerCentralStatus');
   const target=archiveContainer.querySelector('#bangerCentralRows');
   try{
    const response=await fetch('https://xxwqeiuyislnoxsmjuul.supabase.co/rest/v1/nhl_prediction_archive?select=game_id,game_date,away_team,home_team,baseline_away,baseline_home,experimental_away,experimental_home,model_version,experimental_version,status,actual_away,actual_home&order=game_date.desc&limit=20',{headers:{apikey:'sb_publishable_SfeHMIvUkYTuD3jCrWub8w_fPIY0B-G'}});
    if(!response.ok)throw Error('HTTP '+response.status);
    const rows=await response.json();
    hubMark('Posledních 20 zápasů archivu');
    if(!Array.isArray(rows))throw Error('Neplatná odpověď archivu');
    if(!archiveContainer.isConnected)return;
    status.textContent=rows.length?'Posledních '+rows.length+' centrálně uložených zápasů':'Centrální archiv je zatím prázdný. Lokální tracker nadále funguje samostatně.';
    target.innerHTML=rows.map(x=>'<div style="border-bottom:1px solid rgba(114,184,217,.18);padding:10px 0"><b>'+clean(x.game_date)+' · '+clean(x.away_team)+' vs '+clean(x.home_team)+'</b><div>Model '+fmt(x.baseline_away)+' : '+fmt(x.baseline_home)+(Number.isFinite(x.experimental_away)&&Number.isFinite(x.experimental_home)?' · '+clean(x.experimental_version||'xG')+' '+fmt(x.experimental_away)+' : '+fmt(x.experimental_home):'')+'</div><small>'+(x.status==='final'?'Výsledek '+clean(x.actual_away)+' : '+clean(x.actual_home):'Čeká na výsledek')+'</small></div>').join('');
   }catch(e){if(archiveContainer.isConnected)status.textContent='Centrální archiv nyní nelze načíst: '+e.message}
  })();

  // Audit UX: keep advanced archive, diagnostics and local tools accessible,
  // but out of the primary model comparison flow. Existing listeners and fetches survive DOM moves.
  const hubTools=document.createElement('details');
  hubTools.className='analyst-fold banger-hub-tools';
  hubTools.innerHTML='<summary>⚙️ Archiv a nástroje <small>Serverová historie · diagnostika · lokální data</small></summary><div class="analyst-fold-body banger-hub-tools-content"></div>';
  const hubToolsContent=hubTools.querySelector('.banger-hub-tools-content');
  [archiveContainer,hubDiagnostics,localTracker].forEach(section=>{if(section)hubToolsContent.appendChild(section)});
  predictionHubContent.appendChild(hubTools);
  // Keep detailed model accuracy available without occupying the initial screen.
  // Move existing DOM nodes rather than rebuilding them: fetches and listeners remain intact.
  const advancedPanel=document.createElement('details');
  advancedPanel.className='analyst-fold banger-advanced-panel';
  advancedPanel.innerHTML='<summary>🧪 Pokročilá analytika a historie <small>Modely · přesnost · archiv · diagnostika</small></summary><div class="analyst-fold-body banger-advanced-body"></div>';
  const advancedBody=advancedPanel.querySelector('.banger-advanced-body');
  advancedBody.appendChild(accuracyPanel);
  advancedBody.appendChild(hubTools);
  predictionHubContent.appendChild(advancedPanel);
  // Promote the compact model summary to the primary analysis level.
  // The detailed data stays in the collapsed secondary drawer.
  if(analystDrawer&&analystDrawer.parentElement){
    analystDrawer.parentElement.insertBefore(predictionHub,analystDrawer);
  }

 }

 const diag=Array.from(card.querySelectorAll('details')).find(el=>el.querySelector('summary')?.textContent.includes('Diagnostika dat'));
 if(diag){const tmp=document.createElement('div');tmp.innerHTML=diagnostics();diag.replaceWith(tmp.firstElementChild)}
}

global.BangerAnalystReport=Object.freeze({open,close:()=>closeActiveAnalysis?.()});
})(window);
