/* BANGER 10A: presentation-only match selection view, reusable by the fan shell.
 * Data fetching, report callbacks, and all existing analytical calculations stay with the host.
 */
(function(root){
 'use strict';
 root.BangerAnalystListView=Object.freeze({
  loading:()=>'<div id="analyst-list-loading"><div class="dash-heading"><div><div class="tag">◈ BANGER ANALYST</div><h2>Analýza zápasů NHL</h2><p>Vyber zápas a otevři jeho statistický rozbor.</p></div></div><div class="empty">Načítám zápasy…</div></div>',
  error:()=>'<div class="empty" role="status">Zápasy pro analýzu se nepodařilo načíst. <button type="button" class="btn" id="analyst-list-retry">Zkusit znovu</button></div>',
  empty:()=>'<div class="empty">Pro dnešek a zítřek nejsou dostupné zápasy. Zkus to později.</div>',
  matches:(items,safe,teamLogo)=>'<div class="analyst-list">'+items.map(g=>'<article class="analyst-list-card"><div class="analyst-teams"><img src="'+safe(g.awayTeam?.logo||teamLogo(g.awayTeam?.abbrev||''))+'" alt=""><strong>'+safe(g.awayTeam?.abbrev||'—')+' vs '+safe(g.homeTeam?.abbrev||'—')+'</strong><img src="'+safe(g.homeTeam?.logo||teamLogo(g.homeTeam?.abbrev||''))+'" alt=""></div><p>'+safe(g.analysisDate)+' · '+safe(g.gameState==='FUT'||g.gameState==='PRE'?'Před zápasem':'Zápas probíhá nebo skončil')+'</p><button class="btn" data-analyze="'+safe(g.id)+'">◈ PROFESIONÁLNÍ ANALÝZA</button><button class="btn" data-game="'+safe(g.id)+'">DETAIL ZÁPASU</button></article>').join('')+'</div>'
 });
})(window);
