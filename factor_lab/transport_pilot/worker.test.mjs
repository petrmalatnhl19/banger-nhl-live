import assert from 'node:assert/strict';
import test from 'node:test';
import { pilotTick, targetGames } from './worker.mjs';

const slot = Date.parse('2026-12-13T00:00:00Z');
const minute = 60_000;
const game = (lead, overrides = {}) => ({
  id: 2026020516,
  gameType: 2,
  gameState: 'PRE',
  gameScheduleState: 'OK',
  startTimeUTC: new Date(slot + lead * minute).toISOString(),
  ...overrides,
});
const schedule = (...games) => ({ gameWeek: [{ games }] });
const env = {
  PILOT_MODE: 'measure',
  PILOT_END_UTC: '2026-12-20T00:00:00Z',
  PILOT_REPOSITORY: 'owner/research-pilot',
  PILOT_TOKEN: 'test-fixture',
};

test('selects only the designated slots and drops cancelled or late games', () => {
  for (const lead of [50, 54, 60, 64, 70, 74]) {
    assert.equal(targetGames(schedule(game(lead)), slot, slot).length, 1);
  }
  for (const lead of [49, 55, 59, 65, 69, 75]) {
    assert.equal(targetGames(schedule(game(lead)), slot, slot).length, 0);
  }
  assert.deepEqual(targetGames(schedule(game(50)), slot, slot + 6 * minute), []);
  assert.deepEqual(targetGames(schedule(game(60, { gameScheduleState: 'PPD' })), slot, slot), []);
});

test('disabled, expired and production-targeted probes make no requests', async () => {
  const request = () => assert.fail('unexpected network request');
  for (const [overrides, status] of [
    [{ PILOT_MODE: 'disabled' }, 'disabled'],
    [{ PILOT_END_UTC: new Date(slot).toISOString() }, 'pilot_closed'],
    [{ PILOT_REPOSITORY: 'petrmalatnhl19/BANGER-NHL-LIVE' }, 'invalid_configuration'],
  ]) {
    assert.equal((await pilotTick(slot, { ...env, ...overrides }, request, () => slot)).status, status);
  }
});

test('groups simultaneous matches into one dispatch and preserves acknowledgement ID', async () => {
  const packets = [];
  const response = await pilotTick(slot, env, async (url, options) => {
    if (url.startsWith('https://api-web.nhle.com/')) {
      return Response.json(schedule(game(70), game(70, { id: 2026020517 })));
    }
    assert.equal(options.method, 'POST');
    assert.match(url, /owner\/research-pilot\/actions\/workflows\/factor-lab-transport-probe\.yml/);
    packets.push(JSON.parse(JSON.parse(options.body).inputs.packet));
    return Response.json({ workflow_run_id: 123 });
  }, () => slot);
  assert.deepEqual(packets.map(packet => packet.games.length), [2]);
  assert.equal(response.status, 'accepted');
  assert.equal(response.runId, 123);
});

test('a late source or a rejected dispatch does not report acceptance', async () => {
  let calls = 0;
  let clockReads = 0;
  const late = await pilotTick(slot, env, async () => {
    calls++;
    return Response.json(schedule(game(70)));
  }, () => slot + clockReads++ * 5 * minute);
  assert.equal(late.status, 'stale_slot');
  assert.equal(calls, 1);
  const denied = await pilotTick(slot, env, async (url) => url.startsWith('https://api-web.nhle.com/')
    ? Response.json(schedule(game(60)))
    : new Response(null, { status: 403 }), () => slot);
  assert.equal(denied.status, 'dispatch_error');
});
