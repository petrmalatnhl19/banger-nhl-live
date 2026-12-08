const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');
const dir='expanded-stats-screenshots';
fs.mkdirSync(dir,{recursive:true});
(async()=>{const browser=await chromium.launch({headless:true});try{
for(const width of [360,390,430]){
 const context=await browser.newContext({viewport:{width,height:800},isMobile:true,hasTouch:true,timezoneId:'Europe/Prague'});
 try{const page=await context.newPage();
 await page.route('https://fonts.googleapis.com/**',r=>r.abort());
 await page.route('**/functions/v1/nhl-feed?**',async r=>{
 const p=new URL(r.request().url()).searchParams;
 if(p.get('kind')==='moneypuck')return r.fulfill({contentType:'text/csv',body:'name,playerId,situation,I_F_xGoals,I_F_goals\nTest A,1,all,12,10\nTest B,2,all,8,7'});
 if(p.get('kind')==='advanced'){const data=[1,2,3].map(i=>({playerId:i,skaterFullName:'Test hráč '+i,goalieFullName:'Test brankář '+i,teamFullName:'Test tým '+i,points:30-i,goals:12-i,hits:20-i,wins:10-i,ppPoints:8-i}));return r.fulfill({json:{total:data.length,data}});}
 return r.fulfill({json:{games:[],standings:[],data:[]}});
 });
 await page.goto('http://127.0.0.1:8765/classic.html',{waitUntil:'domcontentloaded'});
 await page.locator('#uxMobileNav [data-ux-tab="advanced"]').click();
 assert.equal(await page.locator('[data-adv-section]').count(),6);
 for(const id of ['attack','defense','goalies','special','xg','teams']){
 await page.locator('[data-adv-section="'+id+'"]').click();
 await page.locator('#advPanel .adv-comparison-chart').waitFor({timeout:15000});
 assert.equal(await page.locator('[data-adv-section].selected').getAttribute('data-adv-section'),id);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,'horizontal overflow '+id);
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.screenshot({path:dir+'/'+width+'-'+id+'.png',fullPage:true,animations:'disabled'});
 console.log('PASS visual fixture '+width+' '+id);
 }
 }finally{await context.close();}
}
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
