'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {chromium}=require('playwright');
(async()=>{
 const basic=JSON.parse(await fs.readFile('data/nhl.json','utf8'));
 const fixed=new Date(Date.parse(basic.updatedAt)+60000);
 const day=fixed.toLocaleDateString('sv-SE',{timeZone:'Europe/Prague'});
 const prev=new Date(Date.parse(day+'T12:00Z')-86400000).toISOString().slice(0,10);
 const id=2026020999;
 const pre={id,gameState:'PRE',startTimeUTC:fixed.toISOString(),awayTeam:{abbrev:'DAL',score:null},homeTeam:{abbrev:'BOS',score:null}};
 const live={...pre,gameState:'LIVE',awayTeam:{abbrev:'DAL',score:0},homeTeam:{abbrev:'BOS',score:1},periodDescriptor:{number:1,periodType:'REG'},clock:{timeRemaining:'14:02'}};
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let feed=live,fail=false,requests=0;
  await page.clock.setFixedTime(fixed);
  await page.route('**/data/nhl.json',r=>r.fulfill({json:{...basic,scores:{[day]:[pre],[prev]:[]}}}));
  await page.route('https://**/*',r=>{
   const u=new URL(r.request().url());
   if(u.pathname.endsWith('/functions/v1/nhl-feed')&&u.searchParams.get('kind')==='score'){
    requests++;
    return r.fulfill(fail?{status:503,json:{error:'fixture'}}:{json:{games:u.searchParams.get('date')===day?[feed]:[]}});
   }
   return r.abort();
  });
  await page.goto('http://127.0.0.1:8765/index.html#home');
  const row=page.locator('.match-row[data-match-id="'+id+'"]');
  await row.waitFor();
  await page.waitForFunction(id=>document.querySelector('.match-row[data-match-id="'+id+'"] .score-box')?.textContent==='0 : 1',id);
  assert.match(await row.locator('.status-pill').innerText(),/ŽIVĚ[\s\S]*14:02/);
  assert.equal(await row.getAttribute('data-live'),'true');
  const assertContained=async()=>{
    const bounds=await row.locator('.status-pill').evaluate(pill=>{
      const r=pill.getBoundingClientRect(),club=pill.nextElementSibling.getBoundingClientRect();
      return {within:[...pill.children].every(c=>{const b=c.getBoundingClientRect();return b.left>=r.left-1&&b.right<=r.right+1&&b.top>=r.top-1&&b.bottom<=r.bottom+1&&c.scrollWidth<=c.clientWidth+1}),separate:r.right<=club.left+1};
    });
    assert.ok(bounds.within&&bounds.separate,'live status must fit before club logo');
  };
  for(const width of [320,360,390,430]){
    await page.setViewportSize({width,height:844});
    await assertContained();
  }
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(day=>snapshot.scores[day][0].gameState,day),'PRE');
  const tick=async seconds=>{await page.clock.setFixedTime(new Date(+fixed+seconds*1000));await page.evaluate(()=>refreshLiveScores())};
  fail=true;await tick(31);
  assert.equal(await row.locator('.score-box').innerText(),'0 : 1');
  assert.match(await page.locator('.home-grid').innerText(),/poslední známá data/);
  fail=false;feed={...live,gameState:'FINAL',homeTeam:{abbrev:'BOS',score:2}};await tick(62);
  assert.equal(await row.locator('.score-box').innerText(),'0 : 2');
  assert.equal(await row.getAttribute('data-live'),'false');
  assert.match(await row.locator('.status-pill').innerText(),/KONEC/);
  feed=live;await tick(93);
  assert.equal(await row.locator('.score-box').innerText(),'0 : 2');
  assert.match(await row.locator('.status-pill').innerText(),/KONEC/);
  assert.ok(requests>=4);
  assert.deepEqual(errors,[]);
  console.log('Native home scoreboard PRE→LIVE→outage→FINAL→regression PASS');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
