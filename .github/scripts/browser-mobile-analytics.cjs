"use strict";
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const date = "2026-11-14";
const game = {
  id: 2026020100,
  season: 20262027,
  gameDate: date,
  startTimeUTC: date + "T22:00:00Z",
  gameState: "FUT",
  awayTeam: { abbrev: "DAL" },
  homeTeam: { abbrev: "COL" }
};
const standings = ["DAL", "COL"].map(code => ({
  teamAbbrev: { default: code }, gamesPlayed: 17, points: 24, goalFor: 54, goalAgainst: 43
}));

async function check(browser, width) {
  const context = await browser.newContext({
    viewport: { width, height: 530 }, isMobile: true, hasTouch: true,
    timezoneId: "Europe/Prague", reducedMotion: "reduce"
  });
  try {
    const page = await context.newPage();
    let failScores = false;
    let emptyScores = false;
    let failDetail = false;
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.clock.setFixedTime(new Date(date + "T18:00:00Z"));
    await page.route("https://fonts.googleapis.com/**", route => route.abort());
    await page.route("https://assets.nhle.com/**", route => route.abort());
    await page.route("**/rest/v1/**", route => route.fulfill({ json: [] }));
    await page.route("**/v1/club-schedule-season/**", route => route.fulfill({ json: { games: [] } }));
    await page.route("**/functions/v1/nhl-feed?**", route => {
      const params = new URL(route.request().url()).searchParams;
      const kind = params.get("kind");
      if ((kind === "score" && failScores) || (kind === "game" && failDetail)) {
        return route.fulfill({ status: 503, json: {} });
      }
      const data = kind === "score" ? { games: params.get("date") === date && !emptyScores ? [game] : [] }
        : kind === "game" ? game
        : kind === "standings" ? { standings }
        : { data: [], total: 0, games: [] };
      return route.fulfill({ json: data });
    });
    await page.goto("http://127.0.0.1:8765/classic.html", { waitUntil: "domcontentloaded" });
    await page.locator("#dashRefresh").waitFor({ state: "attached" });
    assert.equal(await page.evaluate(()=>typeof window.BangerAnalystListView?.matches),"function");
    assert.equal(await page.evaluate(()=>typeof window.BangerAnalystDialogView?.open),"function");
    assert.equal(await page.evaluate(()=>typeof window.analyzeGame),"function");
    assert.equal(await page.locator('script[src="./analyst-report.js?v=2"]').count(),1);
    assert.equal(await page.evaluate(()=>typeof window.BangerAnalystReport?.open),"function");
    assert.equal(await page.locator('script[src="./analyst-shared.js?v=1"]').count(),1);
    const helpers=await page.evaluate(()=>({teams:NHL_TEAMS.length,save:normalizeGoalieSavePct({savePctg:92}),csv:mpParseCSV(['team,xGoalsFor','DAL,2.5'].join(String.fromCharCode(10))),value:mpValue({xGoalsFor:"2.5"},"xGoalsFor",["xGoalsFor"]),get:typeof get,teamApi:typeof teamApi}));
    assert.deepEqual(helpers,{teams:32,save:.92,csv:[{team:"DAL",xGoalsFor:"2.5"}],value:2.5,get:"function",teamApi:"function"});
    const mobileNav = page.locator("#uxMobileNav");
    const analyst = mobileNav.getByRole("button", { name: "Analytika" });
    const trigger = page.locator(".analyst-list [data-analyze]").first();
    const dialog = page.getByRole("dialog", { name: "BANGER ANALYST PRO" });
    const close = dialog.getByRole("button", { name: "Zavřít" });
    failScores = true;
    await analyst.click();
    const listRetry = page.locator("#analyst-list-retry");
    await listRetry.waitFor();
    assert.match(await page.locator("#content").innerText(), /nepodařilo načíst/);
    failScores = false;
    emptyScores = true;
    await listRetry.click();
    await page.getByText("Pro dnešek a zítřek nejsou dostupné zápasy. Zkus to později.").waitFor();
    emptyScores = false;
    await page.evaluate(()=>analystPage());
    await trigger.waitFor();
    assert.equal(await trigger.getAttribute("data-analyze"),String(game.id));
    assert.equal(await page.locator(".analyst-list [data-game]").first().getAttribute("data-game"),String(game.id));
    await page.locator("#corePerformancePanel").waitFor();
    const bounds = await trigger.evaluate(button => ({
      bottom: button.getBoundingClientRect().bottom,
      navTop: document.querySelector("#uxMobileNav").getBoundingClientRect().top,
      pageWidth: document.documentElement.scrollWidth
    }));
    assert(bounds.bottom <= bounds.navTop, "first analysis action must be above the bottom navigation");
    assert.equal(bounds.pageWidth, width);
    assert.equal(await analyst.getAttribute("aria-current"), "page");

    failDetail = true;
    await trigger.click();
    await dialog.getByText("Detail zápasu není dostupný").waitFor();
    failDetail = false;
    await dialog.getByRole("button", { name: "Zkusit znovu" }).click();
    await dialog.locator(".analysis-match").waitFor();
    assert.equal(await close.evaluate(element => document.activeElement === element), true);
    assert.equal(await mobileNav.evaluate(element => !!element.closest("[inert]")), true);
    assert.equal(await mobileNav.isVisible(), false);
    await page.keyboard.press("Tab");
    assert.equal(await dialog.evaluate(element => element.contains(document.activeElement)), true);

    const report = dialog.locator('[data-ux-jump="report"]');
    await report.click();
    await dialog.locator(".analyst-expert-report[open]").waitFor();
    await page.waitForFunction(() => {
      const button = document.querySelector(".analysis-close");
      const bounds = button.getBoundingClientRect();
      return bounds.top >= 0 && bounds.bottom <= innerHeight &&
        document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2) === button;
    });
    await close.click();
    await dialog.waitFor({ state: "detached" });
    assert.equal(await trigger.evaluate(button => document.activeElement === button), true);
    assert.equal(await mobileNav.isVisible(), true);
    assert.equal(await page.locator(".wrap").evaluate(el=>el.inert),false);

    await trigger.click();
    await dialog.locator(".analysis-match").waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    assert.equal(await trigger.evaluate(button => document.activeElement === button), true);
    assert.equal(await page.locator(".wrap").evaluate(el=>el.inert),false);
    // Repeated close must not leave the host inert or create duplicate dialogs.
    const closed=await page.evaluate(()=>{const app=document.querySelector(".wrap");const instance=BangerAnalystDialogView.open({app,opener:document.activeElement});instance.close();instance.close();return {inert:app.inert,dialogs:document.querySelectorAll(".analysis-panel").length}});
    assert.deepEqual(closed,{inert:false,dialogs:0});
    // Inject an independent host and check that error/retry uses only that host.
    await page.evaluate(async()=>{const app=document.createElement('div');app.id='analyst-host-fixture';document.body.appendChild(app);window.__hostCalls={detail:0,team:0};await BangerAnalystReport.open('2026020100',document.activeElement,{app,get:async()=>{window.__hostCalls.detail++;throw Error('fixture unavailable')},teamApi:async()=>{window.__hostCalls.team++;return {standings:[]}}})});
    await dialog.getByText('Detail zápasu není dostupný').waitFor();
    assert.equal(await page.locator('#analyst-host-fixture').evaluate(el=>el.inert),true);
    assert.equal(await page.locator('.wrap').evaluate(el=>el.inert),false);
    await dialog.getByRole('button',{name:'Zkusit znovu'}).click();
    await page.waitForFunction(()=>window.__hostCalls.detail===2&&window.__hostCalls.team===2&&!!document.querySelector('.analyst-retry'));
    await close.click();
    await dialog.waitFor({state:'detached'});
    assert.equal(await page.locator('#analyst-host-fixture').evaluate(el=>el.inert),false);
    await page.locator('#analyst-host-fixture').evaluate(el=>el.remove());
    console.log('ANALYST HOST CONTRACT PASS',width);
    assert.deepEqual(errors, []);
    console.log(`PASS UX-04 Analytika ${width} × 530`);
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [360, 390, 430]) await check(browser, width);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
