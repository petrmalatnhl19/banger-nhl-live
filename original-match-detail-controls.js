
(function(){
let running=false;
function sync(){
if(running)return;
const arena=document.getElementById('arenaBody'),root=document.getElementById('lineupProjection');
if(!arena||!root)return;
const teams=[...new Set([...root.querySelectorAll('.lineup-team-item[data-team]')].map(x=>x.dataset.team))];
if(teams.length!==2)return;
running=true;
try{
let nav=arena.querySelector('.lineup-switch');
if(!nav){nav=document.createElement('div');nav.className='lineup-switch';const actual=arena.querySelector('#actualGameGoalies');root.parentNode.insertBefore(nav,actual?.parentNode===root.parentNode?actual:root)}
const selected=teams.includes(arena.dataset.lineupSelected)?arena.dataset.lineupSelected:teams[0];
if(nav.dataset.teams!==teams.join('|')){
nav.replaceChildren();
teams.forEach(ab=>{const btn=document.createElement('button');btn.type='button';btn.dataset.team=ab;btn.textContent=ab;btn.onclick=event=>{if(arena.querySelector('#actualGameGoalies')?.dataset.finalBoxscore==='true')event.stopPropagation();arena.dataset.lineupSelected=ab;sync()};nav.appendChild(btn)});
nav.dataset.teams=teams.join('|');
}
arena.querySelectorAll('.lineup-team-item[data-team]').forEach(el=>{el.hidden=el.dataset.team!==selected});
nav.querySelectorAll('button').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.team===selected)));
}finally{running=false}
}
new MutationObserver(sync).observe(document.body,{childList:true,subtree:true});
})();


document.addEventListener('click',function(e){const btn=e.target.closest('[data-stat-tab]');if(!btn)return;const widget=btn.closest('.banger-stat-widget');if(!widget)return;const id=btn.getAttribute('data-stat-tab');widget.querySelectorAll('[data-stat-tab]').forEach(el=>{const active=el.getAttribute('data-stat-tab')===id;el.classList.toggle('is-active',active);el.setAttribute('aria-pressed',String(active))});widget.querySelectorAll('[data-stat-panel]').forEach(el=>el.classList.toggle('is-active',el.getAttribute('data-stat-panel')===id))});


/* Sorting is scoped to the clicked statistical table and does not change NHL source data. */
document.addEventListener('click',function(ev){const th=ev.target.closest('.banger-sort-head');if(!th)return;const table=th.closest('table'),body=table?.querySelector('tbody');if(!body)return;const heads=[...th.parentElement.children],index=heads.indexOf(th);const asc=th.getAttribute('aria-sort')!=='ascending';heads.forEach(h=>h.removeAttribute('aria-sort'));th.setAttribute('aria-sort',asc?'ascending':'descending');const rows=[...body.rows];rows.sort((a,b)=>{const x=a.cells[index]?.dataset.sortValue??'',y=b.cells[index]?.dataset.sortValue??'';const nx=Number(x),ny=Number(y),numeric=x.trim()!==''&&y.trim()!==''&&Number.isFinite(nx)&&Number.isFinite(ny);const cmp=numeric?nx-ny:x.localeCompare(y,'cs',{numeric:true});return asc?cmp:-cmp});rows.forEach(row=>body.appendChild(row));});
