'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const fixturePath = path.resolve('tests/fixtures/baseline-fan.json');
const source = fs.readFileSync(fixturePath);
const fixture = JSON.parse(source);
const output = path.resolve('fan-baseline-artifacts');
const origin = 'http://127.0.0.1:8765';

async function main() {
  fs.mkdirSync(output, {recursive: true});
  const report = {schemaVersion: 1, sourceSha: execFileSync('git', ['rev-parse', 'HEAD'], {encoding: 'utf8'}).trim(), fixtureSha256: crypto.createHash('sha256').update(source).digest('hex'), fixtureKind: fixture.kind, clock: fixture.clock, scenarios: []};
  const browser = await chromium.launch({headless: true, ...(process.env.BASELINE_CHROMIUM ? {executablePath: process.env.BASELINE_CHROMIUM} : {})});
  try {
    for (const width of [390, 1280]) {
      for (const locale of ['cs', 'en']) {
        const context = await browser.newContext({viewport: {width, height: 844}, isMobile: width === 390, hasTouch: width === 390, timezoneId: 'Europe/Prague', serviceWorkers: 'block'});
        const scenario = {width, locale, checks: [], externalNetwork: 'blocked; feed fulfilled from synthetic fixture'};
        report.scenarios.push(scenario);
        try {
          const page = await context.newPage();
          const errors = [];
          let empty = false;
          page.on('pageerror', e => errors.push(e.message));
          await page.clock.setFixedTime(new Date(fixture.clock));
          await context.route('**/*', route => {
            const request = route.request();
            const url = new URL(request.url());
            if (request.method() !== 'GET') return route.abort();
            if (url.origin === origin) return route.continue();
            if (url.pathname === '/functions/v1/nhl-feed') {
              const kind = url.searchParams.get('kind');
              const day = url.searchParams.get('date');
              if (kind === 'score') return route.fulfill({json: {games: empty ? [] : day === fixture.date ? fixture.games : day === fixture.previousDate ? fixture.previousGames : []}});
              if (kind === 'skaters') return route.fulfill({json: {data: fixture.skaters, total: fixture.skaters.length}});
              if (kind === 'standings') return route.fulfill({json: {standings: fixture.standings}});
              return route.fulfill({json: {data: [], total: 0}});
            }
            return route.abort();
          });
          await page.goto(origin + '/classic.html', {waitUntil: 'domcontentloaded'});
          await page.locator('.dash-games-unified .dash-game').first().waitFor();
          await page.locator('#bangerLanguageSelect').selectOption(locale);
          await page.locator('#dashPlayerRows .dash-row').first().waitFor();
          await page.locator('#dashTeamRows .dash-row-button').first().waitFor();
          assert.equal(await page.locator('.dash-games-unified .dash-game').count(), 2);
          assert.equal(await page.locator('.dash-games-unified .dash-game-live').count(), 1);
          assert.equal(await page.locator('.dash-game-done[data-game="990000003"]').count(), 1);
          assert.equal(await page.locator('#dashTeamRows .dash-row-button').count(), 1);
          assert.equal(await page.locator('#bangerLanguageSelect').inputValue(), locale);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
          scenario.checks.push('pregame+live cards', 'previous final result', 'player and team rows', 'language selection', 'no horizontal overflow');
          await page.screenshot({path: path.join(output, `${width}-${locale}-dashboard.png`), animations: 'disabled'});
          const games = page.locator('#uxMobileNav [data-ux-tab="games"]:visible, #tabGames:visible').first();
          await games.click();
          await page.locator('#content .game[data-game-phase]').first().waitFor();
          assert.equal(await page.locator('#content .game[data-game-phase]').count(), 2);
          assert.equal(await page.locator('#content [data-game-phase="live"]').count(), 1);
          scenario.checks.push('games navigation and live phase');
          await page.screenshot({path: path.join(output, `${width}-${locale}-games.png`), animations: 'disabled'});
          const home = page.locator('#uxMobileNav [data-ux-tab="dashboard"]:visible, #tabDashboard:visible').first();
          scenario.visibleHomeControl = await home.count() > 0;
          assert.equal(scenario.visibleHomeControl, true, 'Games must expose the correct home control at every viewport');
          assert.equal(await page.locator('nav.toolbar').isVisible(), width > 760, 'Desktop toolbar/mobile bottom navigation separation');
          await home.click();
          await page.locator('.dash-games-unified .dash-game').first().waitFor();
          scenario.checks.push('visible home control');
          await games.click();
          await page.locator('#content .game[data-game-phase]').first().waitFor();
          await page.goBack({waitUntil: 'domcontentloaded'});
          await page.locator('.dash-games-unified .dash-game').first().waitFor();
          scenario.checks.push('browser Back return');
          empty = true;
          await page.locator('#dashRefresh').click();
          await page.locator('.dash-games-unified .dash-game-grid > p').waitFor();
          assert.equal(await page.locator('.dash-games-unified .dash-game').count(), 0);
          scenario.checks.push('empty score response');
          assert.deepEqual(errors, [], 'uncaught browser errors');
          scenario.status = 'pass';
        } catch (error) {
          scenario.status = 'fail';
          scenario.error = error.message;
          throw error;
        } finally { await context.close(); }
      }
    }
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(report, null, 2) + '\n');
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
