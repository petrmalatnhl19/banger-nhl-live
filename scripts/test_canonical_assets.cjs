const assert = require('node:assert/strict');
const fs = require('node:fs');
const {spawnSync} = require('node:child_process');
const retired = ['assets/vol2/rink-banner.svg','assets/vol2/stadium-ice.webp','splash-portrait.png','splash-landscape.png'];
const canonical = ['rink-banner.svg','stadium-ice.webp','splash-portrait.webp','splash-landscape.webp'];
for (const path of canonical) assert.ok(fs.statSync(path).size > 0, 'Missing canonical asset: '+path);
for (const path of retired) assert.equal(fs.existsSync(path),false,'Retired asset still present: '+path);
// git grep examines tracked text, excluding this test's own explicit denylist.
const result=spawnSync('git',['grep','-n','-I','-F',...retired.flatMap(path=>['-e',path]),'--','.',' :(exclude)scripts/test_canonical_assets.cjs'.trim()],{encoding:'utf8'});
assert.equal(result.status,1,'Retired reference or grep failure: '+result.stdout+result.stderr);
const legacy=fs.readFileSync('styles/vol2-theme.css','utf8');
for(const asset of canonical.slice(0,2))assert.ok(legacy.includes('../'+asset),'Classic theme must resolve canonical '+asset);
const html=fs.readFileSync('classic.html','utf8');
for(const asset of canonical.slice(2))assert.ok(html.includes(asset),'Classic splash must use '+asset);
console.log('CANONICAL ASSETS PASS: four retired paths absent, four canonical assets present, tracked reference scan clean');
