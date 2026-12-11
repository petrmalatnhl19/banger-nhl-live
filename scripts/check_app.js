// Static syntax and wiring checks for the multi-script GitHub Pages application.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const html = fs.readFileSync('classic.html', 'utf8');
const tags = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
assert(tags.length > 0, 'No script tags found');
let inlineCount = 0;
let externalCount = 0;
for (const [tag, attributes, source] of tags) {
  const src = attributes.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
  if (src) {
    const relative = src[1].split(/[?#]/)[0];
    assert(!/^https?:\/\//i.test(relative), 'Unexpected remote script: ' + relative);
    const file = path.resolve(relative);
    assert(fs.existsSync(file), 'Missing script file: ' + relative);
    new vm.Script(fs.readFileSync(file, 'utf8'), { filename: relative });
    externalCount++;
  } else if (source.trim()) {
    new vm.Script(source, { filename: 'classic.html:inline-' + (++inlineCount) });
  }
}
assert(inlineCount > 0, 'Expected app inline scripts');
const required = ['loadGameTimeline(', 'loadBoxscore(', 'startCzechCommentary(', 'loadLineupProjection(', 'bangerGameTimeline', 'data-match-tab="timeline"'];
const detailSource = fs.readFileSync('original-match-detail.js', 'utf8');
for (const term of required) assert(detailSource.includes(term), 'Missing app feature: ' + term);
assert(html.includes('src="./original-match-detail.js?'), 'Original detail script must be connected to classic host');
const compactDetailCSS = fs.readFileSync('original-match-detail-compact.css', 'utf8');
assert.equal(html.split('href="./original-match-detail-compact.css?').length - 1, 1, 'Compact detail styles must be connected exactly once');
assert(html.indexOf('id="banger-dashboard-compact-leaders"') < html.indexOf('href="./original-match-detail-compact.css?') && html.indexOf('href="./original-match-detail-compact.css?') < html.indexOf('id="banger-compact-home-games-20261107"'), 'Compact detail cascade order must stay unchanged');
for (const selector of ['.arenacard', '.match-tabs', '.banger-commentary-head', '.banger-shotmap', '.banger-period-stats', '.bv-panel', '#arenaBody .match-tab.active']) assert(compactDetailCSS.includes(selector), 'Missing compact detail style: ' + selector);
const additionalDetailStyles = [
  {
    "path": "original-match-detail-tabs.css",
    "selectors": [
      "#boxscoreContent .banger-team-switch",
      ".banger-top-players",
      "#arenaBody .match-tabs"
    ]
  },
  {
    "path": "original-match-detail-lineups-stats.css",
    "selectors": [
      ".final-goalie-grid",
      ".lineup-switch",
      ".lineup-formation",
      "#lineupProjection",
      "#boxscoreContent .banger-stat-tabs",
      ".boxtable"
    ]
  },
  {
    "path": "original-match-detail-broadcast.css",
    "selectors": [
      ".match-broadcast-score",
      ".match-pregame-center",
      ".match-lineup-rink"
    ]
  }
];
for (const {path: stylesheet, selectors} of additionalDetailStyles) {
  const css = fs.readFileSync(stylesheet, 'utf8');
  assert.equal(html.split('href="./' + stylesheet + '?').length - 1, 1, 'Expected exactly one stylesheet link: ' + stylesheet);
  for (const selector of selectors) assert(css.includes(selector), 'Missing detail CSS selector: ' + selector);
}
const detailStyleOrder = ['original-match-detail-compact.css', ...additionalDetailStyles.map(item => item.path)].map(file => html.indexOf('href="./' + file + '?'));
assert(detailStyleOrder.every((position, index) => position >= 0 && (index === 0 || position > detailStyleOrder[index - 1])), 'Original detail stylesheet order changed');
const originalControls = fs.readFileSync('original-match-detail-controls.js', 'utf8');
assert.equal(html.split('src="./original-match-detail-controls.js?').length - 1, 1, 'Original detail controls must load exactly once');
for (const term of ['new MutationObserver(sync)', '[data-stat-tab]', '.banger-sort-head']) assert(originalControls.includes(term), 'Missing original detail control: ' + term);
assert.equal(html.split('src="./original-match-detail-navigation.js?').length - 1, 1, 'Match detail navigation must load exactly once');
assert(html.indexOf('src="./original-match-detail-navigation.js?') < html.indexOf('src="./original-match-detail.js?'), 'Navigation must load before original detail');
assert(detailSource.includes('bangerDetailNavigation.open();') && detailSource.includes('bangerDetailNavigation.close(fromHistory);'), 'Original detail must delegate navigation');
// The original detail must work with injected host helpers, not the native shell's $ or state.
const detailSandbox = { $: () => { throw Error('Global selector must not be used'); } };
vm.runInNewContext(detailSource + '\nthis.createDetail = createBangerOriginalMatchDetail;', detailSandbox);
const detailListeners = [], detailEvents = [], navCloses = [];
const modalClasses = new Set(['hidden']), bodyClasses = new Set(['ux-arena-open']);
const modal = {classList: {add: value => modalClasses.add(value), contains: value => modalClasses.has(value)}};
const fakeBody = {classList: {remove: value => bodyClasses.delete(value)}, style: {overflow: 'hidden'}};
const fakeDoc = {body: fakeBody, addEventListener: (type, handler) => detailListeners.push({type, handler}), dispatchEvent: event => detailEvents.push(event.type)};
detailSandbox.Event = class {constructor(type){this.type=type;}};
const isolatedDetail = detailSandbox.createDetail({
  $: id => {assert.equal(id, 'liveArena'); return modal;},
  safe: String, state: String, dashClubColor: () => '#123456', teamLogo: String,
  get: () => {throw Error('No request expected');},
  bangerDetailNavigation: {open(){},close: fromHistory => navCloses.push(fromHistory)},
  document: fakeDoc, window: {}, location: {search: ''}
});
assert.equal(typeof isolatedDetail.detail, 'function');
assert.equal(typeof isolatedDetail.loadLineupProjection, 'function');
assert(html.includes('get:(...args)=>get(...args)'), 'Classic data provider must resolve the current host implementation');
assert.equal(isolatedDetail.activeGameId, null);
assert.equal(typeof modal.onclick, 'function');
assert.deepEqual(detailListeners.map(item => item.type), ['click','keydown']);
isolatedDetail.closeArena(true);
assert.deepEqual(navCloses, [true]);
assert.deepEqual(detailEvents, ['banger:commentary-stop']);
assert.equal(fakeBody.style.overflow, '');
assert(!bodyClasses.has('ux-arena-open'));
assert(modalClasses.has('hidden'));
assert(html.includes('createBangerOriginalMatchDetail({'), 'Classic must explicitly bind original detail host');
const nativePreview = fs.readFileSync('original-match-detail-native.js','utf8');
const nativeIndex = fs.readFileSync('index.html','utf8');
const nativeMatchCenter = fs.readFileSync('match-center.js','utf8');
const helpersSource = fs.readFileSync('original-match-detail-helpers.js','utf8');
const helpers = vm.runInNewContext(helpersSource + '\ncreateBangerDetailPresentationHelpers()');
assert.equal(helpers.safe('<a>'), '&lt;a&gt;');
assert.equal(helpers.state('FUT'), 'PLÁNOVÁNO');
assert.equal(helpers.dashClubColor('DAL'), '#006847');
const previewWindow = {};
vm.runInNewContext(nativePreview,{URLSearchParams,location:{search:''},window:previewWindow});
assert.equal(previewWindow.BangerNativeOriginalDetail,undefined,'Default native route must remain untouched');
vm.runInNewContext(nativePreview,{URLSearchParams,location:{search:'?gameCenter=original'},window:previewWindow});
assert.equal(typeof previewWindow.BangerNativeOriginalDetail.open,'function','Preview must be explicitly opt-in');
assert(nativeIndex.includes('src="original-match-detail-native.js?'));
assert(nativeMatchCenter.includes('window.BangerNativeOriginalDetail.open(id)'));
for(const match of nativePreview.matchAll(/'([\w./-]+\.(?:js|css))'/g))assert(fs.existsSync(match[1]),'Missing native preview asset: '+match[1]);
assert(/<\/html\s*>/i.test(html), 'Missing closing HTML tag');
console.log('PASS: ' + inlineCount + ' inline and ' + externalCount + ' local external scripts parse; essential NHL app features present.');
