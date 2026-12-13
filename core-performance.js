(()=>{'use strict';
const ROOT='https://xxwqeiuyislnoxsmjuul.supabase.co/rest/v1/';
const APIKEY='sb_publishable_SfeHMIvUkYTuD3jCrWub8w_fPIY0B-G';
const fmt=(n,d=1)=>n==null?'—':Number(n).toLocaleString('cs-CZ',{minimumFractionDigits:d,maximumFractionDigits:d});
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const styles=document.createElement('style');styles.textContent=`
#corePerformancePanel{margin:12px 0;padding:14px;border:1px solid #48d9ff66;border-radius:18px;background:linear-gradient(135deg,#123653,#081a30);color:#e5f6ff;box-shadow:0 10px 32px #0004}
#corePerformancePanel .core-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}#corePerformancePanel .core-head button{min-height:44px;font-size:12px}#corePerformancePanel h3{font-size:19px;margin:0 0 5px;color:#b7f5ff}
#corePerformancePanel p{margin:5px 0 9px;color:#a8c9dc;font-size:13px}
#corePerformancePanel .core-tabs{display:flex;gap:7px;flex-wrap:wrap;margin:9px 0}
#corePerformancePanel button{border:1px solid #4ac9e5;border-radius:11px;padding:8px 10px;background:#153d5c;color:#e8fbff;cursor:pointer;font-weight:700}
#corePerformancePanel button[aria-pressed=true]{background:#176c85}
#corePerformancePanel .core-scroll{overflow-x:visible;width:100%}
#corePerformancePanel table{width:100%;border-collapse:collapse;font-size:clamp(11px,2.8vw,13px);table-layout:fixed;min-width:0}
#corePerformancePanel th,#corePerformancePanel td{padding:9px 3px;text-align:left;border-bottom:1px solid #7cc8e533}
#corePerformancePanel th{color:#9adfeb}#corePerformancePanel th:nth-child(1){width:29%}#corePerformancePanel th:nth-child(2){width:19%}#corePerformancePanel th:nth-child(3){width:24%}#corePerformancePanel th:nth-child(4){width:28%}#corePerformancePanel th:nth-child(n+2),#corePerformancePanel td:nth-child(n+2){text-align:right;white-space:nowrap}#corePerformancePanel .core-best{color:#8cf1c3;font-weight:800}#corePerformancePanel .core-note{font-size:11px;color:#a9c9dc}#corePerformancePanel .core-chart{margin-top:12px;padding:10px;border:1px solid #63c9ec33;border-radius:12px;background:#061a2d80}#corePerformancePanel .core-chart svg{display:block;width:100%;height:auto}#corePerformancePanel .core-chart label{display:block;margin-bottom:7px;color:#bceafa;font-size:12px}#corePerformancePanel .core-chart select{background:#153d5c;color:#fff;border:1px solid #49bfe0;border-radius:8px;padding:7px;width:100%;max-width:230px}#corePerformancePanel .core-chart .core-chart-meta{font-size:11px;color:#9dbfd0;margin:7px 0 0}#corePerformancePanel td:first-child{font-weight:750}

#corePerformancePanel .core-compare-options{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0}
#corePerformancePanel .core-compare-options button{flex:1;min-width:0;min-height:44px;padding:5px 3px;font-size:12px}
#corePerformancePanel .core-compare-legend{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin-top:8px}
#corePerformancePanel .core-compare-legend>div{padding:9px 5px;border:1px solid #477f9b;border-radius:8px;background:#102e43;overflow-wrap:anywhere;font-size:12px}
#corePerformancePanel .core-compare-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}
#corePerformancePanel .core-compare-legend strong,#corePerformancePanel .core-compare-legend small{display:block;margin-top:5px}
#corePerformancePanel .core-compare-legend strong{font-size:20px;font-variant-numeric:tabular-nums}
#corePerformancePanel .core-compare-legend small{color:#aac9da;font-size:11px}

#corePerformancePanel .core-summary-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:10px 0}
#corePerformancePanel .core-summary-card{min-width:0;border:1px solid #477f9b;border-radius:12px;padding:10px 8px;background:linear-gradient(145deg,#173b54,#091e30);overflow-wrap:anywhere}
#corePerformancePanel .core-summary-card[data-model="CORE 4.2"]{border-color:#80e6bc88;background:linear-gradient(145deg,#123e3c,#092238)}
#corePerformancePanel .core-summary-card b{display:block;font-size:13px;color:#cbeafa}
#corePerformancePanel .core-summary-card strong{display:block;font-size:clamp(20px,5.5vw,29px);font-variant-numeric:tabular-nums;margin:7px 0 2px;color:#e4f6ff}
#corePerformancePanel .core-summary-card small{display:block;color:#aac9da;font-size:11px;line-height:1.4}
#corePerformancePanel .core-summary-card .core-summary-role{font-size:10px;letter-spacing:.03em;color:#aac9da}
#corePerformancePanel .core-summary-card[data-model="CORE 4.2"] .core-summary-role{color:#8cf1c3}
#corePerformancePanel .core-delta{padding:9px;border-left:2px solid #75bdd7;background:#0a2335;border-radius:6px;margin:8px 0;color:#d4edf8;font-size:12px}
#corePerformancePanel .core-fold{margin-top:10px;border:1px solid #477f9b66;border-radius:10px;padding:8px;background:#071e2f80}
#corePerformancePanel .core-fold>summary{cursor:pointer;min-height:44px;display:flex;align-items:center;justify-content:space-between;font-size:13px;font-weight:750;color:#c7eaf8;gap:8px}
#corePerformancePanel .core-fold>summary::after{content:'+';font-size:18px}
#corePerformancePanel .core-fold[open]>summary::after{content:'−'}

#corePerformancePanel .core-game-history{display:grid;gap:7px;margin:9px 0}
#corePerformancePanel .core-game-record{min-width:0;border:1px solid #477f9b66;border-radius:10px;padding:8px;background:#0b263c}
#corePerformancePanel .core-game-score{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:6px;margin:7px 0}
#corePerformancePanel .core-game-team{display:flex;align-items:center;justify-content:center;gap:4px;min-width:0;font-size:12px}
#corePerformancePanel .core-game-team img{width:26px;height:26px;object-fit:contain}
#corePerformancePanel .core-game-score strong{font-size:20px;font-variant-numeric:tabular-nums}
#corePerformancePanel .core-game-models{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}
#corePerformancePanel .core-game-models>div{padding:7px 5px;background:#081c2e;border-radius:7px;min-width:0;font-size:12px}
#corePerformancePanel .core-game-models small{display:block;color:#aac9da;font-size:10px;overflow-wrap:anywhere;line-height:1.45}
#corePerformancePanel .core-game-models strong{display:block;margin:4px 0;font-size:15px}
#corePerformancePanel .core-game-controls{display:flex;gap:5px;flex-wrap:wrap}
#corePerformancePanel .core-game-controls button{flex:1;min-height:44px;font-size:11px;padding:5px}

/* Mobile finishing: smaller visual footprint without smaller touch targets. */
#corePerformancePanel .core-compare-line{display:inline-block;width:17px;border-top:3px solid;margin:0 6px 3px 0;vertical-align:middle}
#corePerformancePanel .core-compare-line.dashed{border-top-style:dashed;border-top-width:2px}
#corePerformancePanel .core-chart h4{margin:0 0 9px;font-size:15px;line-height:1.3}
#corePerformancePanel .core-fold{padding:0 8px 0;margin-top:8px}
#corePerformancePanel .core-fold[open]{padding-bottom:8px}
#corePerformancePanel .core-fold>summary{min-height:44px}
#corePerformancePanel .core-summary-card{padding:8px}
#corePerformancePanel .core-summary-card strong{margin:4px 0 3px}
#corePerformancePanel .core-summary-card small{line-height:1.4}
#corePerformancePanel .core-compare-options button[aria-pressed=false]{background:#102e43;border-color:#487e96}
#corePerformancePanel .core-compare-options button[aria-pressed=true]{background:#17647b;border-color:#82cde4}
#corePerformancePanel .core-chart select{min-height:44px}
@media(max-width:479px){
 #corePerformancePanel{padding:11px}
 #corePerformancePanel h3{font-size:17px}
 #corePerformancePanel p{font-size:12px;line-height:1.42}
 #corePerformancePanel p.core-note{font-size:11px}
 #corePerformancePanel .core-chart{padding:8px;margin-top:9px}
 #corePerformancePanel .core-compare-options{margin:4px 0}
 #corePerformancePanel .core-delta{font-size:11px;padding:7px}
}

#corePerformancePanel .core-deep-dive{border-color:#628caa99;background:#102e43b8}
#corePerformancePanel .core-deep-dive>summary{font-size:13px;font-weight:800}
#corePerformancePanel .core-deep-dive[open]{background:#071e2f80}
`;document.head.appendChild(styles);
function table(rows){
 if(!rows.length)return '<p>Zatím nejsou k dispozici vyhodnocené zápasy.</p>';
 const displayRows=rows.filter(r=>['CORE 3.0','CORE 3.1','CORE 3.2','CORE 3.3','CORE 4.0'].includes(r.model));
 if(!displayRows.length)return '<p>Zatím nejsou k dispozici historické modely.</p>';
 const maxAccuracy=Math.max(...displayRows.filter(r=>!r.pending&&r.winner_accuracy_pct!=null).map(r=>Number(r.winner_accuracy_pct)).filter(Number.isFinite));
 const minError=Math.min(...displayRows.filter(r=>!r.pending&&r.goal_mae!=null).map(r=>Number(r.goal_mae)).filter(Number.isFinite));
 const html=displayRows.map(r=>{
  const accuracy=Number(r.winner_accuracy_pct),error=Number(r.goal_mae);
  const winnerBest=!r.pending&&r.winner_accuracy_pct!=null&&Number.isFinite(accuracy)&&accuracy===maxAccuracy;
  const errorBest=!r.pending&&r.goal_mae!=null&&Number.isFinite(error)&&error===minError;
  return '<tr><td>'+esc(r.model)+'</td><td>'+esc(r.games)+'</td><td class="'+(winnerBest?'core-best':'')+'">'+fmt(r.winner_accuracy_pct)+' %</td><td class="'+(errorBest?'core-best':'')+'">'+fmt(r.goal_mae,3)+'</td></tr>';
 }).join('');
 return '<p class="core-note">Starší modely · historické srovnání. CORE 4.1 a 4.2 jsou vyhodnoceny samostatně podle ověřeného času před zápasem výše.</p><div class="core-scroll"><table><thead><tr><th>Model</th><th>Záp.</th><th>Vítěz</th><th>Chyba</th></tr></thead><tbody>'+html+'</tbody></table></div><p class="core-note">Zeleně = nejlepší hodnota v zobrazeném přehledu. Chyba = průměrná odchylka gólů na tým. Malý počet zápasů znamená nejistý výsledek.</p>';
}
function renderTrend(panel){
 const box=panel.querySelector('[data-core-trend]');
 if(!box)return;
 const data=[...(panel._coreData?.trend||[]),...(panel._coreData?.verifiedTrend||[])];
 const valid=r=>r.winner_accuracy_pct!=null&&Number.isFinite(Number(r.winner_accuracy_pct))&&Number(r.winner_accuracy_pct)>=0&&Number(r.winner_accuracy_pct)<=100&&Number.isSafeInteger(Number(r.games))&&Number(r.games)>0;
 const known=['CORE 3.0','CORE 3.1','CORE 3.2','CORE 3.3','CORE 4.0','CORE 4.1','CORE 4.2'];
 const models=known.filter(m=>data.some(r=>r.model===m&&valid(r)));
 const unavailable=known.filter(m=>!models.includes(m));
 if(!models.length){box.innerHTML='<p>Graf zatím nemá dostupné vyhodnotitelné zápasy.</p>';return}
 const selected=panel.dataset.trendManual==='true'&&models.includes(panel.dataset.trendModel)?panel.dataset.trendModel:models[models.length-1];
 const rows=data.filter(r=>r.model===selected).sort((a,b)=>Number(a.games)-Number(b.games));
 const series=rows.filter(valid);
 const games=Number(rows[rows.length-1].games);
 const values=series.map(r=>Number(r.winner_accuracy_pct));
 const width=330,height=140,left=34,right=8,top=10,bottom=25;
 const x=i=>left+(games===1?0:((Number(series[i].games)-1)/(games-1))*(width-left-right));
 const y=v=>top+(100-v)/100*(height-top-bottom);
 const points=values.map((v,i)=>x(i).toFixed(1)+','+y(v).toFixed(1)).join(' ');
 const ticks=[0,25,50,75,100].map(v=>'<line x1="'+left+'" y1="'+y(v)+'" x2="'+(width-right)+'" y2="'+y(v)+'" stroke="#5c9ab5" stroke-opacity=".25"/><text x="'+(left-6)+'" y="'+(y(v)+3)+'" fill="#9dbfd0" font-size="9" text-anchor="end">'+v+'</text>').join('');
 box.innerHTML='<label for="coreTrendModel">Vývoj úspěšnosti vítěze</label><select id="coreTrendModel">'+models.map(m=>'<option value="'+esc(m)+'" '+(m===selected?'selected':'')+'>'+esc(m)+'</option>').join('')+'</select><svg role="img" aria-label="Vývoj přesnosti modelu '+esc(selected)+'" viewBox="0 0 '+width+' '+height+'">'+ticks+'<polyline fill="none" stroke="#5ce6ec" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="'+points+'"/>'+values.map((v,i)=>'<circle cx="'+x(i)+'" cy="'+y(v)+'" r="2.5" fill="#a8fff1"/>').join('')+'<text x="'+left+'" y="'+(height-5)+'" fill="#a6c4d7" font-size="10">1. zápas</text><text x="'+(width-right)+'" y="'+(height-5)+'" fill="#a6c4d7" font-size="10" text-anchor="end">'+games+'. zápas</text></svg><p class="core-chart-meta">'+esc(selected)+' · '+games+' zápasů · aktuálně '+fmt(values[values.length-1])+' %. '+(series[0].verified?'Ověřené předzápasové predikce.':'Historické údaje.')+' Průběžná úspěšnost na vlastním vzorku modelu; nerozhodné predikce se nepočítají do úspěšnosti vítěze. Graf není omezen přepínačem společných zápasů.</p>'+(unavailable.length?'<p class="core-note">Graf zatím nedostupný: '+esc(unavailable.join(', '))+'</p>':'');
 box.querySelector('select').addEventListener('change',e=>{panel.dataset.trendManual='true';panel.dataset.trendModel=e.target.value;renderTrend(panel)});
}

function renderComparison(panel){
 const box=panel.querySelector('[data-core-comparison]');
 if(!box)return;
 const comparison=panel._coreData?.comparison;
 if(!comparison){box.innerHTML='<h4>Porovnání ověřených modelů</h4><p>Ověřený vzorek zatím není dostupný.</p>';return}
 const scope=panel.dataset.compareScope==='all'?'all':'paired';
 const windowSize=[0,20,50,100].includes(Number(panel.dataset.compareWindow))?Number(panel.dataset.compareWindow):0;
 const metric=panel.dataset.compareMetric==='mae'?'mae':'winner';
 const key=metric==='mae'?'goal_mae':'winner_accuracy_pct';
 const label=metric==='mae'?'Průměrná chyba gólů na tým':'Úspěšnost vítěze';
 const rows=comparison[scope]?.[windowSize]||[];
 const models=['CORE 4.1','CORE 4.2'];
 const colors=['#86c6ff','#80e6bc'];
 const groups=models.map((model,i)=>({model,color:colors[i],dashed:i===1,rows:rows.filter(r=>r.model===model)}));
 const maxGames=Math.max(windowSize||1,...rows.map(r=>r.games));
 const minGames=windowSize||1;
 const values=rows.map(r=>r[key]).filter(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0);
 const maxY=metric==='mae'?Math.max(1,Math.ceil(Math.max(0,...values)*2)/2):100;
 const width=330,height=156,left=36,right=10,top=12,bottom=26;
 const x=n=>left+(maxGames===minGames?0:(n-minGames)/(maxGames-minGames)*(width-left-right));
 const y=v=>top+(maxY-v)/maxY*(height-top-bottom);
 const ticks=Array.from({length:5},(_,i)=>maxY*i/4).map(v=>'<line x1="'+left+'" y1="'+y(v)+'" x2="'+(width-right)+'" y2="'+y(v)+'" stroke="#5c9ab5" stroke-opacity=".25"/><text x="'+(left-6)+'" y="'+(y(v)+3)+'" fill="#9dbfd0" font-size="9" text-anchor="end">'+fmt(v,metric==='mae'?2:0)+'</text>').join('');
 const svg=values.length?'<svg role="img" aria-label="'+esc(label)+' – CORE 4.1 a CORE 4.2" viewBox="0 0 '+width+' '+height+'">'+ticks+groups.map(g=>{
  const parts=[];let current=[];
  for(const r of g.rows){
   const v=r[key];
   if(typeof v!=='number'||!Number.isFinite(v)){if(current.length)parts.push(current);current=[];continue}
   current.push([x(r.games),y(v)]);
  }
  if(current.length)parts.push(current);
  return parts.map(part=>part.length===1?'<circle data-core-series="'+g.model+'" cx="'+part[0][0]+'" cy="'+part[0][1]+'" r="'+(g.dashed?2.2:4)+'" fill="'+g.color+'"/>':'<polyline data-core-series="'+g.model+'" fill="none" stroke="'+g.color+'" stroke-width="'+(g.dashed?2:3)+'"'+(g.dashed?' stroke-dasharray="5 4"':'')+' stroke-linejoin="round" stroke-linecap="round" points="'+part.map(p=>p.map(v=>v.toFixed(1)).join(',')).join(' ')+'"/>').join('');
 }).join('')+'<text x="'+left+'" y="'+(height-5)+'" fill="#a6c4d7" font-size="10">'+(windowSize||1)+'. zápas</text><text x="'+(width-right)+'" y="'+(height-5)+'" fill="#a6c4d7" font-size="10" text-anchor="end">'+maxGames+'. zápas</text></svg>':'<p>Pro zvolené okno zatím není dostatek ověřených údajů.</p>';
 const controls=(name,choices,selected)=>'<div class="core-compare-options" role="group" aria-label="'+esc(name)+'">'+choices.map(([value,title])=>'<button type="button" data-compare-control="'+esc(name)+'" data-compare-value="'+esc(value)+'" aria-pressed="'+(String(selected)===String(value))+'">'+esc(title)+'</button>').join('')+'</div>';
 box.innerHTML='<h4>Porovnání ověřených modelů</h4>'+controls('scope',[['paired','Stejné zápasy'],['all','Vlastní vzorek']],scope)+controls('metric',[['winner','Vítěz (%)'],['mae','Chyba gólů']],metric)+controls('window',[[0,'Vše'],[20,'20'],[50,'50'],[100,'100']],windowSize)+'<p class="core-note">'+esc(label)+' · '+(windowSize?'klouzavé okno '+windowSize+' zápasů':'kumulativně od prvního zápasu')+'</p>'+svg+'<div class="core-compare-legend">'+groups.map(g=>{
  const last=g.rows[g.rows.length-1];
  return '<div><span aria-hidden="true" class="core-compare-line'+(g.dashed?' dashed':'')+'" style="border-color:'+g.color+'"></span><b>'+g.model+'</b><strong>'+(last&&last[key]!=null?fmt(last[key],metric==='mae'?3:1)+(metric==='winner'?' %':''):'—')+'</strong><small>'+(last?last.sample+' záp. · '+last.calls+' predikcí vítěze':'Nedostatek dat')+'</small></div>';
 }).join('')+'</div><p class="core-note">'+(scope==='paired'?'Oba modely mají shodné zápasy a pořadí.':'Vlastní vzorky se mohou lišit; osa označuje pořadí zápasu každého modelu, nikoli stejný den.')+' Remízové predikce se počítají jen do chyby gólů. Menší MAE je lepší; podobné křivky se mohou překrývat. Malý vzorek neprokazuje převahu.</p>';
}
function verifiedOverview(result){
 const entries=[['CORE 4.1','Předchozí generace',result.paired41],['CORE 4.2','Produkční generace',result.paired42]];
 const cards=entries.map(([name,role,r])=>'<article class="core-summary-card" data-model="'+name+'"><small class="core-summary-role">'+role+'</small><b>'+name+'</b><strong>'+(r.calls?fmt(100*r.correct/r.calls)+' %':'—')+'</strong><small>'+r.correct+' / '+r.calls+' správně</small><small>'+'MAE '+fmt(r.mae,3)+'</small></article>').join('');
 const a=result.paired41,b=result.paired42;
 const delta=a.calls&&b.calls?100*(b.correct/b.calls-a.correct/a.calls):null;
 const maeDelta=a.mae!=null&&b.mae!=null?b.mae-a.mae:null;
 const signed=(n,d)=>n==null?'—':(n>0?'+':'')+fmt(n,d);
 return '<p class="core-note">Společný ověřený vzorek · '+result.pairedGames+' zápasů. Remízové predikce bez určeného vítěze.</p><div class="core-summary-grid">'+cards+'</div><div class="core-delta">Rozdíl CORE 4.2 proti 4.1: <b>'+signed(delta,1)+' p. b.</b> v úspěšnosti · <b>'+signed(maeDelta,3)+'</b> MAE. Popisný rozdíl, nikoli důkaz převahy.</div>';
}
function renderGameHistory(panel){
 const box=panel.querySelector('[data-core-games-body]');
 if(!box)return;
 const data=panel._coreData?.gameHistory;
 if(!Array.isArray(data)){box.textContent='Ověřená historie momentálně není dostupná.';return}
 const mode=panel.dataset.gameHistoryMode==='all'?'all':'paired';
 const rows=data.filter(g=>mode==='all'||(g.models.core41&&g.models.core42));
 const count=Math.max(10,Number(panel.dataset.gameHistoryLimit)||10);
 const date=n=>new Date(n).toLocaleString('cs-CZ',{timeZone:'Europe/Prague',day:'numeric',month:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit'});
 const team=t=>'<span class="core-game-team">'+(/^[A-Z]{2,3}$/.test(t)?'<img loading="lazy" alt="" src="https://assets.nhle.com/logos/nhl/svg/'+esc(t)+'_light.svg">':'')+'<b>'+esc(t)+'</b></span>';
 const model=(key,label,g)=>{
  const m=g.models[key];
  if(!m)return '<div><b>'+label+'</b><small>Bez ověřené predikce</small></div>';
  const status=m.win===null?'Bez tipu na vítěze':m.win?'Vítěz správně':'Vítěz nesprávně';
  return '<div><b>'+label+'</b><strong>'+fmt(m.away,2)+' : '+fmt(m.home,2)+'</strong><small style="color:'+(m.win===true?'#8cf1c3':m.win===false?'#ffb3a5':'#aac9da')+'">'+status+'</small><small>MAE '+fmt(m.error,3)+'</small><small>Předpověď: '+esc(date(m.predictedAt))+'</small></div>';
 };
 box.innerHTML='<div class="core-game-controls"><button type="button" data-game-history-mode="paired" aria-pressed="'+(mode==='paired')+'">Stejné zápasy</button><button type="button" data-game-history-mode="all" aria-pressed="'+(mode==='all')+'">Všechny ověřené</button></div><p class="core-note">'+rows.length+' zápasů · nejnovější první. Skóre hosté : domácí. Časy v Praze.</p>'+ (panel._coreData.gameHistoryExcluded?'<p class="core-note">Vynecháno duplicitních utkání: '+panel._coreData.gameHistoryExcluded+'</p>':'')+'<div class="core-game-history">'+rows.slice(0,count).map(g=>'<article class="core-game-record"><small class="core-note">'+esc(date(g.kickoff))+' · Konečný výsledek</small><div class="core-game-score">'+team(g.awayTeam)+'<strong>'+esc(g.actualAway)+' : '+esc(g.actualHome)+'</strong>'+team(g.homeTeam)+'</div><div class="core-game-models">'+model('core41','CORE 4.1',g)+model('core42','CORE 4.2',g)+'</div></article>').join('')+'</div>'+(!rows.length?'<p>Žádné zápasy v tomto ověřeném vzorku.</p>':'')+(rows.length>count?'<button type="button" data-game-history-more>Dalších '+Math.min(10,rows.length-count)+' zápasů</button>':'');
}
async function loadVerified(panel,signal){
 const box=panel.querySelector('[data-core-verified]');
 const tableBox=panel.querySelector('[data-core-verified-table]');
 if(!box||!tableBox)return;
 box.textContent='Načítám ověřené CORE 4.1 / 4.2…';
 try{
  const get=async path=>{
   const response=await fetch(ROOT+path,{headers:{apikey:APIKEY},signal,cache:'no-store'});
   if(!response.ok)throw Error('HTTP '+response.status);
   const data=await response.json();
   if(!Array.isArray(data)||data.length>=1000)throw Error('data_incomplete');
   return data;
  };
  const [archive,schedules]=await Promise.all([
   get('nhl_prediction_archive?select=game_id,status,away_team,home_team,actual_away,actual_home,core41_away,core41_home,core41_predicted_at,core42_away,core42_home,core42_predicted_at&status=eq.final&limit=1000'),
   get('nhl_core43_public_schedule_evidence?select=game_id,away_team,home_team,kickoff_at&limit=1000')
  ]);
  if(!panel.isConnected)return;
  const calculate=window.BangerVerifiedAccuracyCalculate;
  if(typeof calculate!=='function')throw Error('verified_calculator_unavailable');
  const result=calculate(archive,schedules,{includeTrend:true,includeComparison:true,includeHistory:true});
  panel._coreData.comparison=result.comparison;
  panel._coreData.gameHistory=result.history;
  panel._coreData.gameHistoryExcluded=result.historyExcludedDuplicates;
  renderGameHistory(panel);
  renderComparison(panel);
  panel._coreData.verifiedTrend=Array.isArray(result.trend)?result.trend:[];
  renderTrend(panel);
  const fmtRow=(name,r)=>'<tr><td>'+name+'</td><td>'+r.games+'</td><td>'+(r.calls?fmt(100*r.correct/r.calls)+' %':'—')+'</td><td>'+(r.mae===null?'—':fmt(r.mae,3))+'</td></tr>';
  box.innerHTML=verifiedOverview(result);
  tableBox.innerHTML='<details class="core-fold" data-core-verified-details><summary>Podrobná tabulka ověřené přesnosti</summary><h4 style="margin:12px 0 5px">✓ Ověřená přesnost CORE 4.1 a 4.2</h4><p class="core-note">Pouze dokončené zápasy s ověřenou předzápasovou predikcí a shodou týmů.</p>'+
   '<table><thead><tr><th>Model</th><th>Záp.</th><th>Vítěz</th><th>Chyba</th></tr></thead><tbody>'+
   fmtRow('CORE 4.1',result.core41)+fmtRow('CORE 4.2',result.core42)+'</tbody></table>'+
   '<p class="core-note">Společný vzorek obou modelů: '+result.pairedGames+' zápasů.</p>'+
   '<table><tbody>'+fmtRow('CORE 4.1',result.paired41)+fmtRow('CORE 4.2',result.paired42)+'</tbody></table></details>';
 }catch(e){
  box.textContent='Ověřená data CORE 4.1 / 4.2 momentálně nejsou dostupná. Nezobrazujeme neověřená čísla.';
  tableBox.textContent='';
  if(panel._coreData){panel._coreData.comparison=null;panel._coreData.gameHistory=null;panel._coreData.verifiedTrend=[];renderComparison(panel);renderGameHistory(panel);renderTrend(panel)}
  console.warn('CORE performance verified data:',e.message);
 }
}
async function load(panel){
 if(panel._loading)return;
 panel._loading=true;
 const area=panel.querySelector('[data-core-body]');
 area.textContent='Načítám přesnost modelů…';
 const verifiedBox=panel.querySelector('[data-core-verified]');
 if(verifiedBox)verifiedBox.textContent='Načítám ověřené modely…';
 const verifiedTable=panel.querySelector('[data-core-verified-table]');
 if(verifiedTable)verifiedTable.textContent='';
 panel._coreData={all:[],paired:[],trend:[]};
 renderComparison(panel);renderTrend(panel);renderGameHistory(panel);
 const refresh=panel.querySelector('[data-core-refresh]');
 if(refresh)refresh.disabled=true;
 const controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),9000);
 try{
  const fetchView=async (view,sort=true,query='')=>{
   const response=await fetch(ROOT+view+'?select=*'+(sort?'&order=model.asc':'')+query,{
    headers:{apikey:APIKEY,Authorization:'Bearer '+APIKEY},
    signal:controller.signal,
    cache:'no-store'
   });
   if(!response.ok){const detail=await response.text().catch(()=> '');throw Error('HTTP '+response.status+(detail?' – '+detail.slice(0,120):''))}
   const result=await response.json();
   if(!Array.isArray(result))throw Error('Neplatná odpověď databáze');
   return result;
  };
  // Stable pagination avoids PostgREST's default row limit truncating later models.
  const fetchTrend=async()=>{
   const out=[],seen=new Set(),size=500;
   for(let page=0;page<20;page++){
    const batch=await fetchView('nhl_core_model_trend',false,'&model=in.('+encodeURIComponent('CORE 3.0,CORE 3.1,CORE 3.2,CORE 3.3,CORE 4.0')+')&order=model.asc,games.asc&limit='+size+'&offset='+(page*size));
    for(const row of batch){
     if(!['CORE 3.0','CORE 3.1','CORE 3.2','CORE 3.3','CORE 4.0'].includes(row.model))continue;
     const key=row.model+'/'+row.games;
     if(seen.has(key))throw Error('duplicate_trend_page');
     seen.add(key);out.push(row);
    }
    if(batch.length<size){
     for(const model of new Set(out.map(r=>r.model))){
      const seq=out.filter(r=>r.model===model).sort((a,b)=>Number(a.games)-Number(b.games));
      if(seq.some((r,i)=>Number(r.games)!==i+1))throw Error('incomplete_trend');
     }
     return out;
    }
   }
   throw Error('trend_pagination_limit');
  };
  // Independent sources: a failed legacy view must not hide verified results.
  const verified=loadVerified(panel,controller.signal);
  const historical=Promise.all([fetchView('nhl_core_model_accuracy'),fetchView('nhl_core_model_head_to_head'),fetchTrend().catch(e=>{console.warn('CORE historical trend unavailable',e.message);return []})]).then(([all,paired,trend])=>{
   if(!panel.isConnected)return;
   Object.assign(panel._coreData,{all,paired,trend});
   render(panel);renderTrend(panel);
  }).catch(e=>{
   if(panel.isConnected){
    panel._coreData.historicalFailed=true;
    area.textContent='Přehled se nepodařilo načíst: '+(e?.name==='AbortError'?'časový limit 9 sekund':'historická data nejsou dostupná')+'. Zkus Aktualizovat.';
   }
  });
  await Promise.all([verified,historical]);
 }catch(e){
  if(panel.isConnected){
   if(verifiedBox)verifiedBox.textContent='Ověřený přehled momentálně není dostupný. Zkus Aktualizovat.';
   area.textContent=e?.name==='AbortError'?'Načítání překročilo 9 sekund. Zkus Aktualizovat.':'Přehled se nepodařilo načíst: '+String(e?.message||e);
  }
 }finally{clearTimeout(timeout);panel._loading=false;if(refresh)refresh.disabled=false}
}
function render(panel){const data=panel._coreData;if(!data||data.historicalFailed)return;const mode=panel.dataset.mode||'paired';const rows=data[mode]||[];panel.querySelector('[data-core-body]').innerHTML=table(rows);panel.querySelector('[data-core-caption]').textContent=mode==='paired'?'Historické srovnání starších modelů na společných zápasech. CORE 4.1 / 4.2 výše používají vlastní ověřený vzorek.':'Starší modely: všechny dostupné dokončené zápasy. CORE 4.1 / 4.2 výše jsou ověřené samostatně.';panel.querySelectorAll('[data-core-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.coreMode===mode)))}
function mount(target){if(!target||!target.isConnected||document.getElementById('corePerformancePanel'))return;const panel=document.createElement('section');panel.id='corePerformancePanel';panel.dataset.mode='paired';panel.innerHTML='<div class="core-head"><h3>📊 Výkonnost CORE</h3><button type="button" data-core-refresh>↻ Aktualizovat</button></div><p>Ověřené výsledky dokončených utkání. Historická úspěšnost není pravděpodobnost výhry v dalším zápase.</p><div data-core-verified aria-live="polite"></div><details class="core-fold core-deep-dive" data-core-deep-dive><summary>Podrobné grafy a historie CORE</summary><div data-core-verified-table></div><div class="core-chart" data-core-comparison aria-label="Porovnání ověřených modelů"></div><details class="core-fold" data-core-games><summary>Historie predikcí · jednotlivé zápasy</summary><div data-core-games-body aria-live="polite"></div></details><details class="core-fold" data-core-history><summary>Historie jednotlivých modelů · CORE 3.0–4.2</summary><div class="core-chart" data-core-trend aria-label="Graf vývoje přesnosti"></div><h4 class="core-history-title">Historické srovnání modelů</h4><div class="core-tabs"><button type="button" data-core-mode="paired" aria-pressed="true">Stejné zápasy</button><button type="button" data-core-mode="all" aria-pressed="false">Všechny zápasy</button></div><p data-core-caption></p><div data-core-body aria-live="polite">Načítám…</div></details></details>';panel.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.gameHistoryMode){panel.dataset.gameHistoryMode=b.dataset.gameHistoryMode;panel.dataset.gameHistoryLimit='10';renderGameHistory(panel);panel.querySelector('[data-game-history-mode="'+b.dataset.gameHistoryMode+'"]')?.focus();return}if(b.hasAttribute('data-game-history-more')){panel.dataset.gameHistoryLimit=String((Number(panel.dataset.gameHistoryLimit)||10)+10);renderGameHistory(panel);(panel.querySelector('[data-game-history-more]')||panel.querySelector('[data-core-games]>summary'))?.focus();return}if(b.dataset.compareControl){const keys={scope:'compareScope',metric:'compareMetric',window:'compareWindow'};const key=keys[b.dataset.compareControl];if(key){panel.dataset[key]=b.dataset.compareValue;renderComparison(panel);panel.querySelector('[data-compare-control="'+b.dataset.compareControl+'"][data-compare-value="'+b.dataset.compareValue+'"]')?.focus()}return}if(b.dataset.coreMode){panel.dataset.mode=b.dataset.coreMode;render(panel)}else if(b.hasAttribute('data-core-refresh'))load(panel)});if(!target.closest('.fan-native'))panel.querySelector('[data-core-deep-dive]').open=true;target.prepend(panel);load(panel);return panel}
function attach(){if(typeof S==='undefined'||S.tab!=='analyst')return;return mount(document.getElementById('content'))}
window.BangerCorePerformanceView=Object.freeze({mount});
const legacyTarget=document.getElementById('content');
if(legacyTarget){const observer=new MutationObserver(attach);observer.observe(legacyTarget,{childList:true});document.addEventListener('click',()=>setTimeout(attach,100));attach();}
})();