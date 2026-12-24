import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Core} from '../lib/core.mjs';
import {random, sha} from '../lib/security.mjs';

const games = ['uno-luck', 'mahjong-wild'], BASE = 1796126400000;
const iso = value => new Date(value).toISOString();
const code = expected => error => error.code === expected;
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'xdplay-operator-usage-'));
  let now = BASE;
  const env = {NODE_ENV: 'test', CORE_ENVIRONMENT: 'sandbox', CORE_OPERATOR_V2_ENABLED: 'true',
    PANEL_SESSION_SECRET: random(40), CORE_DB_PATH: join(dir, 'core.sqlite'),
    UNO_PROVIDER_ORIGIN: 'http://127.0.0.1:18180', MAHJONG_PROVIDER_ORIGIN: 'http://127.0.0.1:18181'};
  const core = new Core({env, clock: () => now});
  t.after(() => { core.close(); rmSync(dir, {recursive: true, force: true}); });
  const op = name => core.createOperator({name, games, protocol_version: 2, currency: 'VCOIN', scale: 2,
    initial_minor: '800000000000000000000000', max_stake_minor: '999999999999999999999999',
    max_payout_minor: '999999999999999999999999'}).operator;
  const sessions = new Map();
  function session(operator, game) {
    const key = operator.id + ':' + game;
    if (!sessions.has(key)) {
      const launch = core.createLaunch(core.operator(operator.id), {game_id: game, player_ref: 'usage-player'}, random(20));
      const token = new URLSearchParams(new URL(launch.launch_url).hash.slice(1)).get('xdplay_launch');
      sessions.set(key, core.redeem({game}, {token, request_id: 'redeem-' + sha(token)}));
    }
    return sessions.get(key);
  }
  async function round(operator, {game = games[0], stake = '11', payout = '3', state = 'settled', ref = random(20)} = {}) {
    const s = session(operator, game), key = {game};
    const request = {tenant_id: operator.id, session_id: s.session_id, round_ref: ref, stake, max_payout: '999999999999999999999999'};
    const r = await core.reserve(key, request);
    const settlement = {tenant_id: operator.id, round_id: r.id, payout, evidence: 'server-outcome-' + ref};
    if (state === 'settled') await core.settle(key, settlement);
    else if (state === 'voided') await core.voidRound(key, {tenant_id: operator.id, round_id: r.id});
    return {r, request, settlement, key, s};
  }
  return {core, op, round, session, time(value) { now = value; },
    usage(operator, from = BASE + 100, to = BASE + 300) { return core.usage(operator.id, {from: iso(from), to: iso(to)}); }};
}

test('period boundaries use settlement completion and exclude unresolved, voided, duplicate and other operator play', async t => {
  const f = fixture(t), a = f.op('Usage A'), b = f.op('Usage B');
  await f.round(a, {stake: '100'}); // Settled before from.
  f.time(BASE + 100);
  const one = await f.round(a, {stake: '11'}); // Exactly from is included.
  const delayed = await f.round(a, {stake: '17', state: 'reserved'});
  await f.round(a, {stake: '31', state: 'reserved'});
  await f.round(a, {stake: '19', state: 'voided'});
  await f.round(b, {stake: '999'});
  f.time(BASE + 200);
  const two = await f.round(a, {game: games[1], stake: '9', payout: '1'});
  await f.core.reserve(two.key, two.request);
  await f.core.settle(two.key, two.settlement);
  await f.core.settle(one.key, one.settlement);
  f.time(BASE + 300);
  await f.round(a, {stake: '200'}); // Exactly to is excluded.
  const result = f.usage(a);
  assert.equal(result.status, 'matched');
  assert.deepEqual(result.totals, {settled_rounds: 2, coin_played_minor: '20', payout_minor: '4', draft_fee_minor: '3'});
  assert.equal(result.rounding, 'DOWN_PER_GAME');
  assert.equal(result.fee_bps, 2000);
  assert.equal(result.commercial_invoice_eligible, false);
  assert.equal(result.production_enabled, false);
  assert.deepEqual(result.games.map(g => [g.game_id, g.coin_played_minor, g.draft_fee_minor]),
    [['mahjong-wild', '9', '1'], ['uno-luck', '11', '2']]);
  assert.equal(f.usage(b).totals.coin_played_minor, '999');
  assert.equal(result.period.time_basis, 'round.finished_at');
  f.time(BASE + 301);
  await f.core.settle(delayed.key, delayed.settlement);
  assert.deepEqual(f.usage(a).totals, result.totals, 'late completion belongs to its completion period');
  f.time(BASE + 400);
  assert.equal(f.usage(a, BASE + 300, BASE + 400).totals.coin_played_minor, '217');
  assert.match(result.limitations.observation, /not an immutable/);
});

test('large exact strings are summed without Number or SQLite floating-point currency', async t => {
  const f = fixture(t), a = f.op('Exact usage'); f.time(BASE + 100);
  const first = '9007199254740993', second = '12345678901234567890123';
  await f.round(a, {stake: first, payout: '9007199254740995'});
  await f.round(a, {stake: second, payout: '12345678901234567890125'});
  f.time(BASE + 300);
  const result = f.usage(a), stake = BigInt(first) + BigInt(second);
  assert.equal(result.totals.coin_played_minor, String(stake));
  assert.equal(result.totals.payout_minor, String(stake + 4n));
  assert.equal(result.totals.draft_fee_minor, String(stake * 2000n / 10000n));
  assert.equal(result.games[0].coin_played_minor, result.totals.coin_played_minor);
});

test('usage requires explicit canonical bounded period and a protected enabled v2 operator', t => {
  const f = fixture(t), a = f.op('Bounded usage'); f.time(BASE + 1000);
  for (const period of [{}, {from: iso(BASE)}, {from: iso(BASE), to: iso(BASE)},
    {from: iso(BASE + 1000), to: iso(BASE)}, {from: iso(BASE), to: iso(BASE + 1001)},
    {from: iso(BASE - 32 * 86400000), to: iso(BASE)},
    {from: '2026-02-31T00:00:00.000Z', to: iso(BASE)},
    {from: '2026-12-01', to: iso(BASE + 1000)}]) {
    assert.throws(() => f.core.usage(a.id, period), code('INVALID_USAGE_PERIOD'));
  }
  const empty = f.usage(a);
  assert.equal(empty.status, 'no_activity');
  assert.deepEqual(empty.games, []);
  assert.deepEqual(empty.totals, {settled_rounds: 0, coin_played_minor: '0', payout_minor: '0', draft_fee_minor: '0'});
  f.core.updateOperator(a.id, {status: 'disabled'});
  assert.throws(() => f.usage(a), code('OPERATOR_DISABLED'));
  const legacy = f.core.createOperator({name: 'Legacy', games, protocol_version: 1}).operator;
  assert.throws(() => f.usage(legacy), code('OPERATOR_V2_PROTOCOL_REQUIRED'));
});

test('journal inconsistencies stop the whole draft instead of silently understating usage', async t => {
  const f = fixture(t), a = f.op('Mismatched journal'); f.time(BASE + 100);
  const done = await f.round(a);
  f.core.append(f.core.operator(a.id), done.s.player_id, done.s.session_id, done.r.id, done.key.game,
    'credit', 1n, done.r.id + ':unexpected-credit');
  f.time(BASE + 300);
  assert.throws(() => f.usage(a), code('USAGE_JOURNAL_MISMATCH'));
});

test('a report beyond the explicit round cap fails and requests a smaller period', t => {
  const f = fixture(t), a = f.op('Usage limit'), s = f.session(a, games[0]);
  f.core.transaction(() => f.core.run(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<10001)
    INSERT INTO rounds(id,operator_id,player_id,session_id,game_id,round_ref,payload_hash,status,currency,scale,stake_minor,max_payout_minor,payout_minor,evidence,created_at,finished_at)
    SELECT 'rd_usage_limit_'||n,?,?,?,?, 'usage-limit-'||n,'test','settled','VCOIN',2,'1','1','0','limit-evidence',?,? FROM seq`,
    a.id, s.player_id, s.session_id, games[0], BASE, BASE + 100));
  f.time(BASE + 300);
  assert.throws(() => f.usage(a), code('USAGE_PERIOD_TOO_LARGE'));
});


test('invoice detail pages capture a single stable closed-period basis', async t => {
  const f = fixture(t), op = f.op('Invoice detail');
  f.time(BASE + 100);
  for (let i = 0; i < 101; i++) await f.round(op, {stake:'5', payout:'7'});
  f.time(BASE + 300);
  const period = {from:iso(BASE), to:iso(BASE + 300), detail:'rounds'};
  const first = f.core.usage(op.id, period);
  const last = f.core.usage(op.id, {...period, offset:first.evidence.next_offset});
  assert.equal(first.evidence.total, 101);
  assert.equal(first.evidence.next_offset, 100);
  assert.equal(last.evidence.next_offset, null);
  assert.equal(first.evidence.digest, last.evidence.digest);
  const ids = [...first.evidence.rounds, ...last.evidence.rounds].map(r => r.round_id);
  assert.equal(new Set(ids).size, 101);
  assert.equal(first.totals.coin_played_minor, '505');
  assert.equal(first.totals.payout_minor, '707');
  assert.equal(first.totals.draft_fee_minor, '101');
  f.time(BASE + 400);
  await f.round(op);
  assert.equal(f.core.usage(op.id, period).evidence.digest, first.evidence.digest);
});
