import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSnapshot} from '../scripts/refresh-nhl.mjs';
function fixture(){
 const scores=Object.fromEntries(Array.from({length:7},(_,i)=>['2026-12-0'+(i+1),[]]));
 scores['2026-12-01'].push({id:2026020001,startTimeUTC:'2026-12-01T20:00:00Z',homeTeam:{abbrev:'DAL'},awayTeam:{abbrev:'BOS'}});
 return {updatedAt:'2026-12-01T12:00:00Z',scores,standings:Array.from({length:32},(_,i)=>({teamAbbrev:'A'+String.fromCharCode(65+Math.floor(i/26),65+i%26)})),skaters:Object.fromEntries(['goals','assists','points'].map(k=>[k,[{name:'Example Skater',value:10}]])),goalies:Object.fromEntries(['wins','savePctg','goalsAgainstAverage','shutouts'].map(k=>[k,[{name:'Example Goalie',value:5}]]))};
}
test('valid snapshot accepted',()=>{const d=fixture();assert.equal(validateSnapshot(d),d)});
for(const [name,mutate] of [
 ['missing club',d=>d.standings.pop()],
 ['duplicate club',d=>d.standings[1]=d.standings[0]],
 ['missing day',d=>delete d.scores['2026-12-07']],
 ['duplicate game',d=>d.scores['2026-12-01'].push(d.scores['2026-12-01'][0])],
 ['invalid game ID',d=>d.scores['2026-12-01'][0].id=0],
 ['same team',d=>d.scores['2026-12-01'][0].awayTeam.abbrev='DAL'],
 ['empty leaderboard',d=>d.skaters.points=[]],
 ['missing category',d=>delete d.skaters.assists],
 ['empty category group',d=>d.goalies={}],
 ['nonconsecutive days',d=>{d.scores['2026-12-09']=d.scores['2026-12-07'];delete d.scores['2026-12-07']}],
 ['invalid calendar date',d=>{d.scores['2026-11-31']=d.scores['2026-12-07'];delete d.scores['2026-12-07']}],
 ['invalid statistic',d=>d.goalies.wins[0].value=null],
 ['invalid timestamp',d=>d.updatedAt='invalid']
])test(name+' rejected',()=>{const d=fixture();mutate(d);assert.throws(()=>validateSnapshot(d))});
