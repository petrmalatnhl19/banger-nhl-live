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
return r.fulfill({json:{standings:['DAL','COL','CAR','BOS','MIN'].map((c,i)=>({teamAbbrev:{default:c},teamName:{default:c},points:35-i})),data:[]}});
});
await page.goto('http://127.0.0.1:8765/',{waitUntil:'domcontentloaded'});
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
await page.evaluate(()=>window.scrollTo(0,0));
await page.screenshot({path:dir+'/'+width+'-viewport.png',animations:'disabled'});
await page.screenshot({path:dir+'/'+width+'-full.png',fullPage:true,animations:'disabled'});
console.log('PASS dashboard visual fixture '+width);
}finally{await context.close();}
}
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
