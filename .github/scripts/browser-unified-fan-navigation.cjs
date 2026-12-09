const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({headless:true});
  await fs.mkdir('unified-nav-screenshots',{recursive:true});
  try {
    for (const width of [360,390,430,1280]) {
      const page = await browser.newPage({viewport:{width,height:width<480?800:900}});
      try {
        // Keep navigation deterministic and independent of VOL2 availability.
        await page.route('https://raw.githubusercontent.com/**', route=>route.abort());
        await page.goto('http://127.0.0.1:8765/index.html#home',{waitUntil:'load'});
        await page.locator('#nav button[data-tab="home"][aria-current="page"]').waitFor();
        const layout = await page.locator('#nav').evaluate(el=>{
          const buttons=Array.from(el.querySelectorAll('button'));
          return {count:buttons.length,columns:getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length,
            fits:buttons.every(b=>{const r=b.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&r.height>=44;})};
        });
        assert.equal(layout.count,8,'all eight navigation items');
        assert.equal(layout.columns,width<480?4:8,'responsive columns');
        assert.ok(layout.fits,'navigation must fit viewport and retain touch targets');
        const select=async name=>{
          await page.locator('#nav button[data-tab="'+name+'"]').click();
          await page.waitForFunction(t=>location.hash==='#'+t&&document.querySelector('#nav button[data-tab="'+t+'"]')?.getAttribute('aria-current')==='page',name);
        };
        await select('games');
        await select('stats');
        await page.goBack();
        await page.waitForFunction(()=>location.hash==='#games'&&document.querySelector('#nav button[data-tab="games"]')?.getAttribute('aria-current')==='page');
        await page.reload({waitUntil:'load'});
        await page.locator('#nav button[data-tab="games"][aria-current="page"]').waitFor();
        await select('home');
        await page.screenshot({path:'unified-nav-screenshots/fan-'+width+'.png'});
        console.log('Unified fan navigation PASS',width,layout);
        const fanHeader=await page.locator('.banger-shell-header').evaluate(e=>({height:e.getBoundingClientRect().height,display:getComputedStyle(e).display}));
        await page.route('**/rest/v1/**',r=>r.fulfill({json:[]}));
        await page.route('**/functions/v1/nhl-feed?**',r=>r.fulfill({json:{games:[],standings:[],data:[],total:0}}));
        await page.locator('#nav .nav-ext').click();
        await page.waitForURL(/classic\.html\?tab=analyst&shell=unified/);
        await page.locator('body.banger-unified-classic .banger-shell-header').waitFor();
        const unified=page.locator('.unified-fan-nav.banger-shell-nav');
        await unified.waitFor();
        assert.equal(await unified.locator('a').count(),8);
        assert.equal(await page.locator('#uxMobileNav').isVisible(),false);
        assert.equal(await page.locator('header.top').isVisible(),false);
        assert.equal(await unified.getByRole('link',{name:'Analytika'}).getAttribute('aria-current'),'page');
        const classicHeader=await page.locator('.banger-shell-header').evaluate(e=>({height:e.getBoundingClientRect().height,display:getComputedStyle(e).display}));
        assert.equal(classicHeader.display,fanHeader.display);
        assert.ok(Math.abs(classicHeader.height-fanHeader.height)<=4,'shared header height');
        const classicLayout=await unified.evaluate(el=>({columns:getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length,fits:Array.from(el.querySelectorAll('a')).every(a=>{const r=a.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&r.height>=44;})}));
        assert.equal(classicLayout.columns,width<480?4:8);
        assert.ok(classicLayout.fits,'classic navigation fits');
        await page.screenshot({path:'unified-nav-screenshots/classic-'+width+'.png'});
        await unified.getByRole('link',{name:'Domů'}).click();
        await page.waitForURL(/index\.html#home/);
        await page.locator('#nav button[data-tab="home"][aria-current="page"]').waitFor();
        await page.goBack();
        await page.locator('body.banger-unified-classic .banger-shell-nav').waitFor();
        console.log('Unified classic shell PASS',width,classicLayout);
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
