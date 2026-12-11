"use strict";
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

async function nativePreferences(browser) {
  const base = "http://127.0.0.1:8765/";
  const contexts = await Promise.all([390, 1280].map(width =>
    browser.newContext({ viewport: { width, height: 900 } })));
  try {
    const [first, second] = await Promise.all(contexts.map(async context => {
      await context.route(/^https:\/\//, route => route.abort());
      return context.newPage();
    }));
    async function select(page, route, club) {
      await page.locator('#nav [data-tab="' + route + '"]').click();
      await page.locator("#club").selectOption(club);
      await page.waitForFunction(value => document.querySelector("#club")?.value === value, club);
    }
    const favorite = page => page.locator("#favorite-logo").getAttribute("alt");
    await Promise.all([first, second].map(page => page.goto(base + "#arena")));
    await select(first, "arena", "DAL");
    await first.locator("[data-set-favorite]").click();
    await select(second, "arena", "NYR");
    await second.locator("[data-set-favorite]").click();
    await select(first, "arena", "BOS");
    await select(first, "lineups", "SEA");
    await first.reload();
    assert.equal(await first.locator("#club").inputValue(), "SEA");
    assert.equal(await favorite(first), "DAL");
    assert.equal(await favorite(second), "NYR");

    await first.locator('#nav [data-tab="arena"]').click();
    assert.equal(await first.locator("#club").inputValue(), "BOS");
    await first.goBack();
    assert.equal(await first.locator("#club").inputValue(), "SEA");
    await first.locator("[data-classic-compat]").click();
    assert.match(first.url(), /classic\.html/);
    await first.waitForFunction(() => document.getElementById("unified-favorite-logo")?.alt === "DAL");
    await first.goBack();
    assert.equal(await first.locator("#club").inputValue(), "SEA");
    assert.equal(await favorite(first), "DAL");
    await select(first, "arena", "DAL");
    await first.locator("[data-set-favorite]").click();
    assert.equal(await first.locator("[data-set-favorite]").getAttribute("aria-pressed"), "false");
    assert.equal(await first.evaluate(() => localStorage.getItem("banger-favorite-team-v1")), null);
    await first.locator('#nav [data-tab="lineups"]').click();
    assert.equal(await first.locator("#club").inputValue(), "SEA");
    assert.equal(await favorite(second), "NYR");
    console.log("Native favorite, arena and lineup preference isolation PASS");
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.BANGER_TEST_CHROMIUM });
  try {
    for (const width of [360, 390, 430]) {
      const context = await browser.newContext({ viewport: { width, height: 530 }, isMobile: true, hasTouch: true });
      try {
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", e => errors.push(e.message));
        await page.route("https://fonts.googleapis.com/**", r => r.abort());
        await page.goto("http://127.0.0.1:8765/classic.html", { waitUntil: "domcontentloaded" });
        const picker = page.locator("header.top .fan-team-picker");
        await picker.waitFor({ state: "attached" });
        const summary = picker.locator("summary");
        assert.equal(await summary.getAttribute("aria-label"), "Změnit oblíbený tým NHL");
        const headerLayout = await page.locator("header.top").evaluate(el => ({
          height:el.getBoundingClientRect().height,
          logoTop:el.querySelector(".brand").getBoundingClientRect().top,
          pickerTop:el.querySelector(".fan-team-picker").getBoundingClientRect().top,
          languageTop:el.querySelector("#bangerLanguageBox")?.getBoundingClientRect().top
        }));
        assert(Math.abs(headerLayout.logoTop - headerLayout.pickerTop) < 25, "Logo and team picker share a row");
        if (headerLayout.languageTop != null) assert(Math.abs(headerLayout.logoTop - headerLayout.languageTop) < 25, "Language selector shares row");
        await summary.click();
        // FAN-12: the new searchable gallery replaces the visible native select.
        const gallery = picker.locator(".fan-team-gallery");
        await gallery.waitFor({ state: "visible" });
        const modalLayout = await gallery.evaluate(el => {
          const r = el.getBoundingClientRect();
          return {x:r.x,right:r.right,width:r.width,height:r.height,position:getComputedStyle(el).position};
        });
        assert.equal(modalLayout.position, "fixed", "Team gallery must be a modal overlay");
        assert(modalLayout.width >= width * 0.85, "Gallery width at " + width);
        assert(modalLayout.height >= 150, "Gallery height at " + width);
        assert(modalLayout.x >= -1 && modalLayout.right <= width + 1, "Gallery fits viewport at " + width);
        assert.equal(await gallery.locator(".fan-team-choice").count(), 32, "All NHL teams available");
        await gallery.locator('input[type="search"]').fill("Dallas");
        assert.equal(await gallery.locator(".fan-team-choice").count(), 1, "Team search filters choices");
        await gallery.locator(".fan-team-choice").click();
        assert.equal(await page.locator("body").getAttribute("data-fan-team"), "DAL");
        assert.equal(await summary.locator("img.fan-header-club-logo").getAttribute("alt"), "Dallas Stars");
        assert.equal(await page.evaluate(() => localStorage.getItem("banger-favorite-team-v1")), "DAL");
        assert.equal(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue("--fan-accent").trim().toUpperCase()), "#8FCEAE");
        const themed = await page.evaluate(() => {
          const header = document.querySelector("header.top");
          const css = getComputedStyle(header);
          return { border:css.borderBottomColor, background:css.backgroundImage };
        });
        assert.match(themed.background, /gradient/i, "Team-colored header gradient");
        assert.notEqual(themed.border, "rgba(0, 0, 0, 0)", "Team-colored header border");
        await page.reload({ waitUntil: "domcontentloaded" });
        assert.equal(await page.locator("body").getAttribute("data-fan-team"), "DAL");
        await picker.locator("summary").click();
        await picker.locator(".fan-team-choice").filter({hasText:"New York Rangers"}).click();
        assert.equal(await page.locator("body").getAttribute("data-fan-team"), "NYR");
        await picker.locator("summary").click();
        await picker.locator(".fan-team-reset").click();
        assert.equal(await page.locator("body").getAttribute("data-fan-team"), null);
        assert.equal(await page.evaluate(() => localStorage.getItem("banger-favorite-team-v1")), null);
        const pickerBounds = await picker.boundingBox();
        assert(pickerBounds && pickerBounds.x >= 0 && pickerBounds.x + pickerBounds.width <= width + 1, "Picker within viewport " + width);
        assert.deepEqual(errors, [], "No browser errors at " + width + "px");
        console.log("FAN-08 mobile favorite picker PASS:", width);
      } finally { await context.close(); }
    }
    await nativePreferences(browser);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
