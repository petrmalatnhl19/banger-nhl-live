/* BANGER 10B: generic report dialog lifecycle and loading view.
 * The host supplies its application container; report data stays outside this module.
 */
(function(root){
 'use strict';
 const shell=()=>'<div class="tag">NHL · DATOVÉ CENTRUM</div><h2>◈ BANGER ANALYST PRO</h2>';
 function open({app,opener,onClose}){
  if(!app)throw Error('Missing report host');
  const dialog=document.createElement('div');
  dialog.className='analysis-panel';
  dialog.setAttribute('role','dialog');
  dialog.setAttribute('aria-modal','true');
  dialog.setAttribute('aria-label','BANGER ANALYST PRO');
  const wasInert=app.inert;
  let closed=false;
  function close(restoreFocus=true){
   if(closed)return;
   closed=true;
   dialog.remove();
   app.inert=wasInert;
   document.removeEventListener('keydown',onKey);
   onClose?.();
   if(restoreFocus&&opener?.isConnected)opener.focus({preventScroll:true});
  }
  function onKey(e){if(e.key==='Escape'){e.preventDefault();close()}}
  dialog.innerHTML='<div class="analysis-card"><button class="analysis-close" type="button">✕ Zavřít</button><div class="analysis-content">'+shell()+'<div class="analyst-loading-stage" role="status" aria-live="polite"><div class="analyst-loading-line"><span class="analyst-loading-dot"></span><strong>Připravuji přehled zápasu</strong></div><p>Načítám ověřené informace z NHL. Další podrobnosti doplním průběžně.</p><div class="analyst-skeleton analyst-skeleton-score" aria-hidden="true"></div><div class="analyst-skeleton analyst-skeleton-line" aria-hidden="true"></div><div class="analyst-skeleton analyst-skeleton-line short" aria-hidden="true"></div><div class="analyst-skeleton analyst-skeleton-grid" aria-hidden="true"></div></div></div></div>';
  const card=dialog.querySelector('.analysis-card');
  const reportContent=card.querySelector('.analysis-content');
  dialog.onclick=e=>{if(e.target===dialog||e.target.closest('.analysis-close'))close()};
  document.body.appendChild(dialog);
  app.inert=true;
  document.addEventListener('keydown',onKey);
  card.querySelector('.analysis-close').focus({preventScroll:true});
  return {root:dialog,card,reportContent,close,shell};
 }
 root.BangerAnalystDialogView=Object.freeze({open});
})(window);
