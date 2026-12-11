/* Shared presentation helpers for the original match-detail hosts. */
function createBangerDetailPresentationHelpers(){
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function state(v){return ({LIVE:'🔴 ŽIVĚ',CRIT:'🔴 ŽIVĚ',FINAL:'KONEC',OFF:'KONEC',FUT:'PLÁNOVÁNO',PRE:'PŘED ZÁPASEM'})[v]||v||'—'}
const dashClubColor=code=>({"ANA":"#f47a38","BOS":"#ffb81c","BUF":"#003087","CAR":"#ce1126","CBJ":"#002654","CGY":"#c8102e","CHI":"#cf0a2c","COL":"#6f263d","DAL":"#006847","DET":"#ce1126","EDM":"#ff4c00","FLA":"#c8102e","LAK":"#a2aaad","MIN":"#154734","MTL":"#af1e2d","NJD":"#ce1126","NSH":"#ffb81c","NYI":"#00539b","NYR":"#0038a8","OTT":"#c52032","PHI":"#f74902","PIT":"#fcb514","SEA":"#99d9d9","SJS":"#006d75","STL":"#002f87","TBL":"#002868","TOR":"#00205b","UTA":"#71afe5","VAN":"#00843d","VGK":"#b4975a","WPG":"#004c97","WSH":"#c8102e"})[String(code||'').toUpperCase()]||'#387a9e';
return Object.freeze({safe,state,dashClubColor});
}
