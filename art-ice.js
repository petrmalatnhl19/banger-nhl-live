/* ART 19: select independent crops of the generated stadium ice texture.
   Only CSS custom properties; no data fetching or continuous animation. */
(()=>{"use strict";
 const selector=".section,.masthead.hero,.source-strip,#nav,.match-row,.game-card,.leader-row,.standing-row,.news-card,.match-center";
 const seen=new WeakSet();let sequence=0;
 const observer=typeof ResizeObserver==="function"?new ResizeObserver(entries=>{
   for(const {target,contentRect:{width,height}} of entries){
     if(width<=0||height<=0)continue;
     const aspect=640/360;
     const overscan=Math.max(width,height*aspect,520)*1.12;
     target.style.setProperty("--ice-photo-size",Math.ceil(overscan)+"px "+Math.ceil(overscan/aspect)+"px");
   }
 }):null;
 function apply(el){
   if(seen.has(el))return;seen.add(el);
   const id=++sequence, x=(id*.618033988749895)%1,y=(id*.414213562373095)%1;
   el.style.setProperty("--ice-photo-position",(100*x).toFixed(2)+"% "+(100*y).toFixed(2)+"%");
   observer?.observe(el);
 }
 function scan(root){if(root.nodeType===1&&root.matches(selector))apply(root);root.querySelectorAll?.(selector).forEach(apply);}
 scan(document);
 new MutationObserver(records=>{for(const r of records){
   if(r.type==="attributes"){if(r.target.matches(selector))apply(r.target);}
   else {for(const node of r.removedNodes){if(node.nodeType===1){if(!node.isConnected&&seen.has(node)){observer?.unobserve(node);seen.delete(node)}node.querySelectorAll?.(selector).forEach(el=>{if(!el.isConnected&&seen.has(el)){observer?.unobserve(el);seen.delete(el)}})}}for(const node of r.addedNodes)if(node.nodeType===1)scan(node);}
 }}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["class"]});
})();
