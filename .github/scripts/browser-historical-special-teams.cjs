const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {chromium}=require('playwright');

(async()=>{
 const report=JSON.parse(await fs.readFile('data/historical-special-teams.json','utf8'));
 const base='http://127.0.0.1:8765';
 const teams=Object.entries(report.teams).filter(([,t])=>t.available&&t.powerplay?.combinations?.length&&t.penaltykill?.combinations?.length);
 assert.ok(teams.length>0,'actual source must provide both strength types for at least one club');
 const codes=teams.map(([code])=>code);
 const browser=await chromium.launch({headless:true});
 await fs.mkdir('historical-lineup-screenshots',{recursive:true});
 try{
  for(const width of [360,390,1280]){
   const page=await browser.newPage({viewport:{width,height:900}});
   try{
    await page.route('https://raw.githubusercontent.com/**',r=>r.abort());
    await page.goto(base+'/index.html?data=local#lineups',{waitUntil:'domcontentloaded'});
    await page.locator('#club').waitFor();
    for(const code of [codes.includes('DAL')?'DAL':codes[0],codes.find(c=>c!=='DAL'&&c!==codes[0])||codes[0]]){
     await page.locator('#club').selectOption(code);
     await page.waitForFunction(c=>selected===c&&document.querySelector('#club')?.value===c&&document.querySelector('#panel')?.textContent.includes('ODEHRANÉ UTKÁNÍ'),code);
     const historic=page.locator('#panel section').filter({has:page.getByRole('heading',{name:'Historické kombinace z posledního utkání',exact:true})}).last();
     await historic.waitFor();
     const t=report.teams[code];
     const count=t.powerplay.combinations.length+t.penaltykill.combinations.length;
     await page.waitForFunction(n=>{const h=[...document.querySelectorAll('#panel h2,#panel h3')].find(x=>x.textContent==='Historické kombinace z posledního utkání');return h?.closest('section')?.querySelectorAll('.rink-line').length===n},count);
     assert.match(await historic.innerText(),/nejde o oficiální PP1\/PP2/);
     assert.equal(await historic.locator('.rink-line').count(),count);
     assert.ok(await historic.locator('.rink-line-label').first().isVisible());
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'no horizontal page overflow');
     await historic.scrollIntoViewIfNeeded();
     await page.screenshot({path:'historical-lineup-screenshots/'+code+'-'+width+'.png'});
     console.log('Historical cards PASS',code,width,count);
    }
   }finally{await page.close()}
  }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
