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
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
