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

import {normalize as normalizeGame} from '../scripts/game-details.mjs';
function gameFixture(){
 const id=2026020001;
 const game={id,gameState:'FINAL',awayTeam:{abbrev:'DAL'},homeTeam:{abbrev:'COL'}};
 const awayTeam={id:25,abbrev:'DAL',score:2},homeTeam={id:21,abbrev:'COL',score:1};
 const box={id,gameState:'FINAL',awayTeam,homeTeam,playerByGameStats:{awayTeam:{},homeTeam:{}}};
 const play={id,awayTeam,homeTeam,rosterSpots:[{playerId:1,firstName:'A',lastName:'B'}],plays:[{typeDescKey:'game-end',periodDescriptor:{number:3}}]};
 return [game,box,play];
}
test('complete observed game detail accepted',()=>{const d=normalizeGame(...gameFixture());assert.equal(d.id,2026020001);assert.equal(d.state,'FINAL');assert.equal(d.events.length,1)});
for(const [name,mutate] of [
 ['wrong boxscore club',d=>d[1].awayTeam={abbrev:'BOS'}],
 ['wrong play-by-play club',d=>d[2].homeTeam={abbrev:'BUF'}],
 ['empty events',d=>d[2].plays=[]],
 ['missing roster spots',d=>delete d[2].rosterSpots],
 ['missing boxscore stats',d=>delete d[1].playerByGameStats],
 ['final state regression',d=>d[1].gameState='LIVE']
])test('game detail: '+name+' rejected',()=>{const d=gameFixture();mutate(d);assert.throws(()=>normalizeGame(...d))});
