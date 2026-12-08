const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');
const dir='dashboard-design-screenshots';
fs.mkdirSync(dir,{recursive:true});
(async()=>{const browser=await chromium.launch({headless:true});try{
for(const width of [360,390,430,1280]){
const context=await browser.newContext({viewport:{width,height:width===1280?900:850},isMobile:width!==1280,hasTouch:width!==1280,timezoneId:'Europe/Prague'});
try{const page=await context.newPage();const day='2026-11-29';
await page.clock.setFixedTime(new Date(day+'T18:00:00Z'));
await page.route('**/rest/v1/**',r=>r.fulfill({json:[]}));
await page.route('**/functions/v1/nhl-feed?**',r=>{
const p=new URL(r.request().url()).searchParams,k=p.get('kind');
if(k==='score')return r.fulfill({json:{games:p.get('date')===day?[{id:2026020100,gameState:'LIVE',startTimeUTC:day+'T16:00:00Z',awayTeam:{abbrev:'MIN',score:2},homeTeam:{abbrev:'CHI',score:1}},{id:2026020101,gameState:'FUT',startTimeUTC:day+'T22:00:00Z',awayTeam:{abbrev:'VAN'},homeTeam:{abbrev:'BOS'}}]:[]}});
if(k==='skaters')return r.fulfill({json:{total:5,data:['Connor McDavid','Nathan MacKinnon','Jason Robertson','Leon Draisaitl','David Pastrnak'].map((name,i)=>({playerId:[8478402,8477492,8480027,8477934,8477956][i],skaterFullName:name,teamAbbrevs:['EDM','COL','DAL','EDM','BOS'][i],points:40-i}))}});
return r.fulfill({json:{standings:['DAL','COL','CAR','BOS','MIN'].map((c,i)=>({teamAbbrev:{default:c},teamName:{default:c},points:35-i,gamesPlayed:25-i})),data:[]}});
});
await page.goto('http://127.0.0.1:8765/classic.html',{waitUntil:'domcontentloaded'});
await page.locator('.dash-games-unified .dash-game').first().waitFor();
await page.locator('#dashPlayerRows .dash-row').first().waitFor();
assert.equal(await page.locator('.dash-games-unified .dash-game').count(),2);
assert.equal(await page.locator('.dash-games-unified .dash-game-live').count(),1);
assert.equal(await page.locator('.dash-games-unified .dash-game').first().evaluate(e=>e.style.getPropertyValue('--dash-away')),'#154734');
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
{
const logo=page.locator('.dash-games-unified .dash-game-teams img').first();
const size=await logo.boundingBox();
assert(size&&size.width>=(width===1280?46:29)&&size.height>=(width===1280?46:29),'club logo must be at least 29px');
const badge=await page.locator('.dash-games-unified .dash-game-live .dash-game-state').boundingBox();
const card=await page.locator('.dash-games-unified .dash-game-live').boundingBox();
assert(badge&&card&&badge.width<card.width*.8,'LIVE badge must not span card');
}
await page.locator('#dashTeamRows .dash-row-button img').first().waitFor();
assert.equal(await page.locator('#dashTeamRows .dash-row-button').count(),5);
const teamRows=page.locator('#dashTeamRows .dash-row-button');
const boxes=await teamRows.evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,height:r.height}}));
assert(boxes.every((b,i)=>b.x===boxes[0].x&&(!i||b.y>=boxes[i-1].y+boxes[i-1].height)),'teams stack vertically without overlap');
assert.deepEqual(await teamRows.locator('.dash-team-gp').allTextContents(),['25','24','23','22','21']);
assert.deepEqual(await teamRows.locator('b').allTextContents(),['35','34','33','32','31']);
assert.equal(await page.locator('#dashPlayerRows .dash-leader-logo').first().evaluate(e=>getComputedStyle(e).width),'24px');
assert.ok(await page.locator('#dashPlayerRows .dash-leader-row').first().evaluate(e=>e.style.getPropertyValue('--dash-club')));
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);

if(width!==1280){
// design-v2.2 (vzhled VOL2): řádky zápasů zůstávají kompaktní, lídři a týmy mají výšku jako ve VOL2
for(const [selector,min,max] of [['.dash-games-unified .dash-game:not(.dash-game-live)',40,46],['#dashPlayerRows .dash-leader-row',50,62],['#dashTeamRows .dash-row-button',40,52]]){
 const heights=await page.locator(selector).evaluateAll(es=>es.map(e=>e.getBoundingClientRect().height));
 assert(heights.length&&heights.every(h=>h>=min&&h<=max),selector+' compact height: '+heights.join(','));
}
const liveGeometry=await page.locator('.dash-games-unified .dash-game-live').evaluate(e=>{
 const card=e.getBoundingClientRect();
 const parts=[...e.querySelectorAll('.dash-game-state,.dash-game-teams,.dash-game-teams img,.dash-game-teams strong,.dash-game-hint')].map(n=>n.getBoundingClientRect());
 const badge=e.querySelector('.dash-game-state').getBoundingClientRect(),teams=e.querySelector('.dash-game-teams').getBoundingClientRect();
 return {height:card.height,contained:parts.every(r=>r.top>=card.top-0.5&&r.bottom<=card.bottom+0.5&&r.left>=card.left-0.5&&r.right<=card.right+0.5),separate:badge.bottom<=teams.top+0.5};
});
assert(liveGeometry.height>=68&&liveGeometry.height<=96,'LIVE card height: '+JSON.stringify(liveGeometry));
assert(liveGeometry.contained&&liveGeometry.separate,'LIVE card contents must remain inside without overlapping: '+JSON.stringify(liveGeometry));
for(const selector of ['header.top .fan-team-picker summary','header.top #bangerLanguageBox']){
 const frame=page.locator(selector);await frame.waitFor({state:'visible'});
 assert(await frame.evaluate(e=>{const c=getComputedStyle(e);return parseFloat(c.borderTopWidth)>=1&&c.borderTopStyle!=='none'&&parseFloat(c.borderTopLeftRadius)>=8}),selector+' visible frame');
}
}
const assets=await page.evaluate(async()=>{
const imgs=[...document.querySelectorAll('.dash-games-unified .dash-game-teams img,#dashTeamRows img,#dashPlayerRows .dash-portrait')];
return Promise.all(imgs.map(async img=>{
img.loading='eager';
await Promise.race([img.decode().catch(()=>{}),new Promise(r=>setTimeout(r,5000))]);
const r=img.getBoundingClientRect(),c=getComputedStyle(img);
return {src:img.currentSrc||img.src,group:img.closest('#dashTeamRows')?'team':img.classList.contains('dash-portrait')?'portrait':'game',width:r.width,height:r.height,naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight,objectFit:c.objectFit,loaded:img.complete&&img.naturalWidth>0};
}));
});
fs.writeFileSync(dir+'/'+width+'-assets.json',JSON.stringify(assets,null,2));
console.log('ASSET GEOMETRY '+width+' '+JSON.stringify(assets));
for(const a of assets.filter(a=>a.group==='team'))assert(a.width>=26&&a.height>=26,'compact standings crest remains readable');
await page.evaluate(()=>window.scrollTo(0,0));
await page.screenshot({path:dir+'/'+width+'-viewport.png',animations:'disabled'});
await page.screenshot({path:dir+'/'+width+'-full.png',fullPage:true,animations:'disabled'});
console.log('PASS dashboard visual fixture '+width);
const gamesNav=page.locator('#uxMobileNav [data-ux-tab="games"]:visible, #tabGames:visible').first();
await gamesNav.click();
const cards=page.locator('#content .game.analyst-list-card[data-game-phase]');
await cards.first().waitFor();
assert.equal(await cards.count(),2);
assert.equal(await cards.filter({has:page.locator('[data-game-score="2026020100"]')}).getAttribute('data-game-phase'),'live');
assert.equal(await cards.first().evaluate(e=>e.style.getPropertyValue('--match-away')),'#154734');
const logo=cards.first().locator('.analyst-teams img').first();
await logo.waitFor({state:'visible'});
const geometry=await logo.evaluate(e=>{const c=getComputedStyle(e),r=e.getBoundingClientRect();return {width:r.width,height:r.height,cssWidth:c.width,cssHeight:c.height,maxWidth:c.maxWidth,transform:c.transform,ancestors:[e.parentElement,e.closest('article')].map(n=>({className:n.className,transform:getComputedStyle(n).transform,animation:getComputedStyle(n).animationName}))}});
console.log('MATCH CREST GEOMETRY '+width+' '+JSON.stringify(geometry));
await page.screenshot({path:dir+'/'+width+'-match-center-diagnostic.png',animations:'disabled'});
await page.waitForFunction(({min})=>{const e=document.querySelector('#content .game.analyst-list-card[data-game-phase] .analyst-teams img');if(!e)return false;const r=e.getBoundingClientRect();return r.width>=min&&r.height>=min},{min:width===1280?64:52},{timeout:5000});
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
await page.evaluate(()=>window.scrollTo(0,0));
await page.screenshot({path:dir+'/'+width+'-match-center-viewport.png',animations:'disabled'});
await page.screenshot({path:dir+'/'+width+'-match-center-full.png',fullPage:true,animations:'disabled'});
console.log('PASS match center visual fixture '+width);

}finally{await context.close();}
}
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
