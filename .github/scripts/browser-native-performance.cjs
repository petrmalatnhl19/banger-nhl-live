'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const { chromium } = require('playwright');
const origin = 'http://127.0.0.1:8765';
const output = 'fan-baseline-artifacts/native-performance.json';
const basic = JSON.parse(fs.readFileSync('data/nhl.json', 'utf8'));
const season = JSON.parse(fs.readFileSync('data/player-stats.json', 'utf8'));
const clock = new Date(Math.max(Date.parse(basic.updatedAt), Date.parse(season.updatedAt)) + 60000);
const report = { schemaVersion: 1, sourceSha: execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
  clock: clock.toISOString(), environment: 'Chromium, loopback Python HTTP server, committed snapshots, external HTTPS blocked, no CPU/network throttling, wall-clock Date only fixed',
  method: '3 cold/warm pairs per viewport; same context for warm navigation, no Playwright routing; 1s settling after home content; counts include local HTTP only; warm is reuse/revalidation under local server, not Pages cache; INP not measured', scenarios: [] };
const round = v => Math.round(v*100)/100;
async function measure(page, phase, viewport, repeat) {
  const started = performance.now();
  const requests = [];
  const listener = req => { const url = new URL(req.url()); if(url.origin===origin) requests.push({path:url.pathname,type:req.resourceType()}); };
  const errors = [];
  const errorListener = e => errors.push(e.message);
  page.on('request',listener);
  page.on('pageerror',errorListener);
  const item = {viewport,repeat,phase,status:'running'};
  report.scenarios.push(item);
  try {
    await page.goto(origin+'/index.html#home',{waitUntil:'domcontentloaded'});
    await page.locator('#panel .home-grid').waitFor({timeout:15000});
    await page.waitForFunction(()=>document.querySelector('#source-label').textContent.includes('VLASTNÍ'));
    item.homeReadyMs = round(performance.now()-started);
    await page.waitForTimeout(1000);
    item.initial = await page.evaluate(()=>{
      const nav = performance.getEntriesByType('navigation')[0];
      if(!nav)throw new Error('Native PerformanceNavigationTiming unavailable');
      const local = performance.getEntriesByType('resource').filter(e=>new URL(e.name).origin===location.origin);
      const all = [nav,...local].filter(Boolean);
      return {domContentLoadedMs:nav.domContentLoadedEventEnd, fcpMs:performance.getEntriesByName('first-contentful-paint')[0]?.startTime??null,
        lcpMs:window.__perf.lcp, cls:window.__perf.cls, longTaskCount:window.__perf.tasks.length, longTaskTotalMs:window.__perf.tasks.reduce((a,b)=>a+b,0),
        resourceEntries:local.length, transferBytes:all.reduce((a,e)=>a+e.transferSize,0), encodedBodyBytes:all.reduce((a,e)=>a+e.encodedBodySize,0),
        zeroTransferEntries:local.filter(e=>e.transferSize===0&&e.encodedBodySize>0).length,
        supported:window.__perf.supported};
    });
    item.initialRequests=requests.slice();
    assert(!item.initialRequests.some(r=>r.path==='/expanded-stats.js'),'optional stats script must not load on home');
    const routes=[['games','#panel .game-list'],['stats','#panel .stats-modes'],['arena','#panel .club-hero'],['home','#panel .home-grid']];
    item.navigation=[];
    for(const [tab,selector] of routes){
      const offset=requests.length,t=performance.now();
      await page.locator('#nav button[data-tab="'+tab+'"]').click();
      await page.locator(selector).waitFor({timeout:15000});
      item.navigation.push({tab,readyMs:round(performance.now()-t),requests:requests.slice(offset)});
    }
    assert.deepEqual(errors,[]);
    item.status='pass';
  }catch(e){item.status='fail';item.error=e.message;throw e}
  finally{page.off('request',listener);page.off('pageerror',errorListener)}
}
async function main(){
  fs.mkdirSync('fan-baseline-artifacts',{recursive:true});
  const browser=await chromium.launch({headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  try{
    report.browser=browser.version();
    for(const width of [390,1280])for(let repeat=1;repeat<=3;repeat++){
      const context=await browser.newContext({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390,timezoneId:'Europe/Prague',serviceWorkers:'block'});
      try{
        const page=await context.newPage();
        // Freeze wall-clock dates only. Preserve native Performance and its entry buffers.
        await page.addInitScript(epoch=>{
          const RealDate=Date;
          const FixedDate=new Proxy(RealDate,{
            apply(){return new RealDate(epoch).toString()},
            construct(target,args,newTarget){return Reflect.construct(target,args.length?args:[epoch],newTarget)},
            get(target,key,receiver){return key==='now'?()=>epoch:Reflect.get(target,key,receiver)}
          });
          window.Date=FixedDate;
        },clock.getTime());
        const cdp=await context.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.setBlockedURLs',{urls:['https://*']});
        await page.addInitScript(()=>{
          const supported=PerformanceObserver.supportedEntryTypes;
          window.__perf={lcp:null,cls:0,tasks:[],supported};
          for(const [type,cb] of [
            ['largest-contentful-paint',e=>{window.__perf.lcp=e.startTime}],
            ['layout-shift',e=>{if(!e.hadRecentInput)window.__perf.cls+=e.value}],
            ['longtask',e=>window.__perf.tasks.push(e.duration)]
          ])if(supported.includes(type))new PerformanceObserver(list=>list.getEntries().forEach(cb)).observe({type,buffered:true});
        });
        await measure(page,'cold',width,repeat);
        await page.goto('about:blank');
        await measure(page,'warm',width,repeat);
      }finally{await context.close()}
    }
  }finally{await browser.close();fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');
    for(const s of report.scenarios)console.log('NATIVE_PERF '+JSON.stringify({viewport:s.viewport,repeat:s.repeat,phase:s.phase,status:s.status,homeReadyMs:s.homeReadyMs,initial:s.initial,initialRequestCount:s.initialRequests?.length,navigation:s.navigation?.map(n=>({tab:n.tab,readyMs:n.readyMs,requests:n.requests.length})),error:s.error}));}
}
main().catch(e=>{console.error(e);process.exitCode=1});
