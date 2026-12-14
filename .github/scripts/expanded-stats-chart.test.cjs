const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync('expanded-stats.js','utf8');
const line=html.split('\n').find(l=>l.startsWith('function advComparisonChart('));
assert.ok(line,'chart renderer exists');
const ctx={safe:s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))};
vm.createContext(ctx);vm.runInContext(line,ctx);
const render=ctx.advComparisonChart;
const e=(value,name='Player')=>({value,name,display:String(value)});
assert.equal(render([], 'Metric','NHL'),'');
assert.equal(render([e(NaN),e(Infinity),e(null)],'Metric','NHL'),'');
const mixed=render([e(-5),e(0),e(5)],'Metric','NHL');
assert.match(mixed,/class="negative" style="left:0%;width:50%"/);
assert.match(mixed,/class="positive" style="left:50%;width:50%"/);
assert.match(mixed,/class="positive" style="left:50%;width:0%"/);
assert.match(render([e(0)],'Metric','NHL'),/width:0%/);
assert.match(render([e(-5)],'Metric','NHL'),/left:0%;width:100%/);
assert.match(render([e(5)],'Metric','NHL'),/left:0%;width:100%/);
assert.match(render([e(1,'<script>')],'Metric','MoneyPuck.com'),/&lt;script&gt;/);
assert.match(render([e(1)],'Metric','MoneyPuck.com'),/MoneyPuck.com/);
for(const fn of ['renderAdvanced','mpRender']){const src=html.split('\n').find(l=>l.startsWith('function '+fn+'('));assert.ok(src.includes('advComparisonChart('),fn+' uses chart');new vm.Script(src);}
console.log('ANALYTICS-01 chart regression passed');

// Derived metrics use only real input fields, preserving zero and negative output.
const fanSource=html.slice(html.indexOf('const mpFanFields='),html.indexOf('const mpFanExplanations='));
const api=vm.runInNewContext(fanSource+';({mpFanKey,mpFanValue})');
const {mpFanKey,mpFanValue}=api;
const verify=(row,key,expected)=>{const actual=mpFanValue(row,key,Object.keys(row));if(Number.isNaN(expected)?!Number.isNaN(actual):Math.abs(actual-expected)>1e-8||!Number.isFinite(actual))throw Error(key+': '+actual+' expected '+expected);};
verify({I_F_goals:'9',I_F_xGoals:'12'},'skaterGoalsAboveXg',-3);
verify({I_F_xGoals:'3',icetime:'7200'},'skaterXg60',1.5);
verify({xGoals:'18',goals:'20',icetime:'7200'},'goalieGsax60',-1);
verify({xGoalsFor:'60',xGoalsAgainst:'40'},'teamXgShare',60);
verify({OnIce_F_highDangerShots:'6',OnIce_A_highDangerShots:'4'},'skaterHdShare',60);
verify({highDangerShotsFor:'7',highDangerShotsAgainst:'3'},'teamHdShare',70);
verify({OnIce_F_goals:'5',OnIce_F_shotsOnGoal:'50',OnIce_A_goals:'4',OnIce_A_shotsOnGoal:'50'},'skaterPdo',102);
verify({goalsFor:'5',shotsOnGoalFor:'50',goalsAgainst:'4',shotsOnGoalAgainst:'50'},'teamPdo',102);
verify({xGoals:'5',goals:'0'},'gsax',5);
verify({xGoals:'5',goals:''},'gsax',NaN);
verify({I_F_xGoals:'3',icetime:'0'},'skaterXg60',NaN);
verify({xGoalsFor:'0',xGoalsAgainst:'0'},'teamXgShare',NaN);
verify({xGoalsFor:'0',xGoalsAgainst:'4'},'teamXgShare',0);
verify({onIce_xGoalsPercentage:'0.57'},'onIce_xGoalsPercentage',57);
verify({corsiForPercentage:'0.52'},'corsiPercentage',52);
verify({xGoals:'5',goals:'-1'},'gsax',NaN);
verify({goalsFor:'6',shotsOnGoalFor:'5',goalsAgainst:'1',shotsOnGoalAgainst:'5'},'teamPdo',NaN);
if(mpFanKey('teamHdShare',['highDangerShotsFor'])!==null)throw Error('missing column');

console.log('ANALYTICS-02 MoneyPuck derived metric fixtures passed');
