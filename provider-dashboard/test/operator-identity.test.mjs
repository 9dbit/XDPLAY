import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Core} from '../lib/core.mjs';
import {catalog} from '../lib/catalog.mjs';
import {operatorV2Enabled} from '../lib/operator-identity.mjs';
import {random, sha} from '../lib/security.mjs';
import {WalletError} from '../lib/wallet.mjs';
import {createOperatorGameDisplay} from '../sdk/game-display.mjs';

const games = catalog.map(g => g.id);
const config = (expected_version = 0, numerator = '3') => ({expected_version,
  transaction: {code: 'VCOIN', scale: 2},
  display: {code: 'IDR', scale: 0, symbol: 'Rp', rate: {numerator, denominator: '2'}},
  locale: 'id-ID', rounding: 'HALF_EVEN'});
const code = expected => error => error.code === expected;
function fixture(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'xdplay-operator-identity-'));
  let now = Date.now();
  const env = {NODE_ENV: 'test', CORE_ENVIRONMENT: 'sandbox', CORE_OPERATOR_V2_ENABLED: 'true',
    PANEL_SESSION_SECRET: random(40), CORE_DB_PATH: join(dir, 'core.sqlite'),
    CORE_DEPLOYMENT_ID: 'core-operator-identity-test',
    ...Object.fromEntries(catalog.map((game, i) => [game.env, 'http://127.0.0.1:' + (18000 + i)])),
    ...options.env};
  let core = new Core({env, clock: () => now, ...(options.transport ? {transport: options.transport} : {})});
  t.after(() => { core.close(); rmSync(dir, {recursive: true, force: true}); });
  return {env, get core() { return core; }, tick(ms) { now += ms; },
    restart() { core.close(); core = new Core({env, clock: () => now, ...(options.transport ? {transport: options.transport} : {})}); },
    op(name = 'Operator test', extra = {}) { return core.createOperator({name, games, currency: 'VCOIN',
      scale: 2, protocol_version: 2, initial_minor: '1000000', currency_display: config(), ...extra}).operator; }};
}
const launch = (core, op, game = games[0], ref = 'opaque-player-001', key = random(20)) =>
  core.createLaunch(core.operator(op.id), {game_id: game, player_ref: ref}, key);
const redeem = (core, result) => {
  const token = new URLSearchParams(new URL(result.launch_url).hash.slice(1)).get('xdplay_launch');
  return core.redeem({game: result.game_id}, {token, request_id: 'redeem-' + sha(token)});
};
const display = (session, core) => createOperatorGameDisplay(session, {gameId: session.game,
  operatorId: session.tenant_id, sessionId: session.session_id, coreDeploymentId: core.deploymentIdentity.deployment_id,
  clock: core.clock});

test('protected mode requires explicit sandbox and never weakens local rehearsal guards', () => {
  assert.equal(operatorV2Enabled({}), false);
  for (const env of [{}, {CORE_ENVIRONMENT: 'production'}, {CORE_ENVIRONMENT: 'preproduction'},
    {CORE_ENVIRONMENT: 'sandbox', CORE_V2_IDENTITY_TEST_ONLY: 'true'},
    {CORE_ENVIRONMENT: 'sandbox', CORE_V2_EVIDENCE_TEST_ONLY: 'true'},
    {CORE_ENVIRONMENT: 'sandbox', CORE_V2_REFERENCE_TEST_ONLY: 'true'}]) {
    assert.throws(() => new Core({env: {...env, CORE_OPERATOR_V2_ENABLED: 'true'}}), /Operator V2/);
  }
  assert.equal(operatorV2Enabled({CORE_ENVIRONMENT: 'sandbox', CORE_OPERATOR_V2_ENABLED: 'true',
    NODE_ENV: 'production', RAILWAY_PROJECT_ID: 'hosted-test-project'}), true);
  assert.throws(() => new Core({env: {CORE_ENVIRONMENT: 'sandbox', NODE_ENV: 'test',
    CORE_V2_IDENTITY_TEST_ONLY: 'true', RAILWAY_PROJECT_ID: 'hosted-test-project'}}), /restricted to explicit local sandbox tests/);
});

test('all five real Core games pin stable operator identity and immutable display versions across restart', async t => {
  const f = fixture(t), a = f.op(), b = f.op('Other operator'), c = f.core;
  const olderPlayer = 'pl_' + sha(a.id + '\nopaque-player-001\nOLDCOIN').slice(0, 40);
  c.run('INSERT INTO players VALUES(?,?,?,?,?,?,?)', olderPlayer, a.id, 'opaque-player-001', 'OLDCOIN', 0, '77', 1);
  const firstLaunch = launch(c, a), first = redeem(c, firstLaunch), original = c.all('SELECT * FROM players ORDER BY id');
  assert.equal(first.v2_session_kind, 'operator-sandbox');
  assert.equal(first.v2_synthetic_only, false);
  assert.equal(first.commercial_invoice_eligible, false);
  assert.equal(display(first, c).format('1001'), 'Rp 1.502');
  for (const game of games) {
    const session = redeem(c, launch(c, a, game));
    assert.equal(session.xdplay_player_id, first.xdplay_player_id);
    assert.equal(session.player_fingerprint, first.player_fingerprint);
    assert.equal(display(session, c).snapshot.currency_display.version, 1);
    const status = await c.status({game}, {tenant_id: a.id, session_id: session.session_id});
    assert.deepEqual(display(status, c).snapshot, display(session, c).snapshot);
  }
  const other = redeem(c, launch(c, b));
  assert.notEqual(other.xdplay_player_id, first.xdplay_player_id);
  assert.notEqual(other.player_fingerprint, first.player_fingerprint);
  assert.deepEqual(c.operatorV2.view(first.session_id, b.id), {});
  assert.equal(c.get('SELECT COUNT(*) n FROM operator_v2_identity_aliases WHERE identity_id=?', first.xdplay_player_id).n, 2);
  const beforeLedger = c.all('SELECT * FROM ledger ORDER BY id');
  const updated = c.updateOperator(a.id, {currency_display: config(1, '5')}, 'staff:test');
  assert.equal(updated.currency_display.version, 2);
  assert.throws(() => c.updateOperator(a.id, {currency_display: config(1)}), code('STALE_VERSION'));
  const next = redeem(c, launch(c, a));
  assert.equal(display(next, c).format('1001'), 'Rp 2.502');
  assert.equal(display(first, c).format('1001'), 'Rp 1.502');
  assert.deepEqual(c.all('SELECT * FROM ledger ORDER BY id'), beforeLedger);
  assert.deepEqual(c.all('SELECT * FROM players WHERE operator_id=? ORDER BY id', a.id), original);
  assert.throws(() => c.run('UPDATE operator_v2_currency_versions SET config_json=? WHERE operator_id=?', '{}', a.id), /immutable/);
  assert.throws(() => c.run('DELETE FROM operator_v2_identity_aliases WHERE legacy_player_id=?', olderPlayer), /immutable/);
  assert.throws(() => c.run('UPDATE operator_v2_session_snapshots SET currency_version=2 WHERE session_id=?', first.session_id), /immutable/);
  f.restart();
  const restored = redeem(f.core, launch(f.core, a, games[4]));
  assert.equal(restored.xdplay_player_id, first.xdplay_player_id);
  assert.equal(restored.player_fingerprint, first.player_fingerprint);
  const oldStatus = await f.core.status({game: first.game}, {tenant_id: a.id, session_id: first.session_id});
  assert.equal(display(oldStatus, f.core).snapshot.currency_display.version, 1);
  assert.equal(f.core.get('PRAGMA integrity_check').integrity_check, 'ok');
});

test('additive migration leaves existing sessions, players and wallet journal intact', t => {
  const f = fixture(t, {env: {CORE_OPERATOR_V2_ENABLED: 'false'}}), c = f.core;
  assert.throws(() => f.op(), code('OPERATOR_V2_NOT_ENABLED'));
  const op = f.op('Existing v2 operator', {currency_display: undefined});
  const old = redeem(c, launch(c, op));
  assert.equal(old.xdplay_player_id, undefined);
  const players = c.all('SELECT * FROM players'), ledger = c.all('SELECT * FROM ledger'), oldRow = c.session(old.session_id);
  f.env.CORE_OPERATOR_V2_ENABLED = 'true'; f.restart();
  const session = redeem(f.core, launch(f.core, op));
  assert.match(session.xdplay_player_id, /^xp_/);
  assert.equal(session.currency_display.version, 1);
  assert.equal(session.player_id, old.player_id);
  assert.deepEqual(f.core.all('SELECT * FROM players'), players);
  assert.deepEqual(f.core.all('SELECT * FROM ledger'), ledger);
  assert.deepEqual(f.core.session(old.session_id), oldRow);
  assert.equal(f.core.sessionView(oldRow).xdplay_player_id, undefined);
});

test('invalid enrollment and settings roll back atomically; disabled operator stops balance and new play', async t => {
  let balanceCalls = 0;
  const f = fixture(t, {transport: async () => { balanceCalls++; return {balance_minor: '1000'}; }}), c = f.core;
  const count = () => c.get('SELECT COUNT(*) n FROM operators').n;
  assert.throws(() => f.op('Wrong currency', {currency_display: {...config(), transaction: {code: 'USD', scale: 2}}}), code('SESSION_CURRENCY_MISMATCH'));
  assert.equal(count(), 0);
  assert.throws(() => f.op('Legacy display', {protocol_version: 1}), code('OPERATOR_V2_PROTOCOL_REQUIRED'));
  assert.equal(count(), 0);
  const legacy = f.op('Legacy remains legacy', {protocol_version: 1, currency_display: undefined});
  assert.equal(launch(c, legacy).xdplay_player_id, undefined);
  const op = f.op('External', {wallet_mode: 'seamless', wallet_url: 'https://wallet.example/callback'}), session = redeem(c, launch(c, op));
  assert.throws(() => c.updateOperator(op.id, {status: 'disabled', currency_display: config(1)}), code('OPERATOR_DISABLED'));
  assert.equal(c.operator(op.id).status, 'enabled');
  c.updateOperator(op.id, {status: 'disabled'});
  await assert.rejects(c.status({game: session.game}, {tenant_id: op.id, session_id: session.session_id}), code('OPERATOR_DISABLED'));
  assert.equal(balanceCalls, 0);
  assert.throws(() => launch(c, op), code('OPERATOR_DISABLED'));
});

test('round status is bound to engine, tenant and session and resolves ambiguous wallet effects exactly once', async t => {
  const receipts = new Map(); let debitCalls = 0, creditCalls = 0;
  const transport = async (op, secret, action, p) => {
    if (action === 'status') return receipts.get(p.transaction_id) || {status: 'not_found'};
    const receipt = {status: 'applied', transaction_id: p.transaction_id, amount_minor: p.amount_minor,
      currency: op.currency, scale: op.scale, balance_minor: action === 'debit' ? '900' : '950'};
    receipts.set(p.transaction_id, receipt);
    if (action === 'debit') debitCalls++;
    if (action === 'credit') creditCalls++;
    throw new WalletError('WALLET_OUTCOME_UNKNOWN');
  };
  const f = fixture(t, {transport}), op = f.op('External', {wallet_mode: 'seamless', wallet_url: 'https://wallet.example/callback'}), other = f.op('Other');
  const session = redeem(f.core, launch(f.core, op)), second = redeem(f.core, launch(f.core, op)), key = {game: session.game};
  const query = {tenant_id: op.id, session_id: session.session_id, round_ref: 'unknown-test-round'};
  const request = {...query, stake: '100', max_payout: '1000'};
  assert.equal((await f.core.engineAction(key, 'round-status', query)).status, 'not_found');
  await assert.rejects(f.core.engineAction({game: games[1]}, 'round-status', query), code('SESSION_NOT_FOUND'));
  await assert.rejects(f.core.engineAction(key, 'round-status', {...query, tenant_id: other.id}), code('SESSION_NOT_FOUND'));
  await assert.rejects(f.core.reserve(key, request), code('WALLET_OUTCOME_UNKNOWN'));
  const intent = f.core.roundStatus(key, query);
  assert.equal(intent.status, 'intent'); assert.equal(intent.pending_action, 'reserve');
  assert.equal(f.core.roundStatus(key, {...query, session_id: second.session_id}).status, 'not_found');
  f.restart();
  const reserved = await f.core.reserve(key, request);
  assert.equal(reserved.status, 'reserved'); assert.equal(debitCalls, 1);
  await assert.rejects(f.core.reserve(key, {...request, stake: '101'}), code('IDEMPOTENCY_CONFLICT'));
  const settlement = {tenant_id: op.id, round_id: reserved.id, payout: '50', evidence: 'persisted-native-outcome'};
  await assert.rejects(f.core.settle(key, settlement), code('WALLET_OUTCOME_UNKNOWN'));
  const pending = f.core.roundStatus(key, query);
  assert.equal(pending.status, 'reserved'); assert.equal(pending.pending_action, 'settle'); assert.equal(pending.payout, '50');
  f.core.revoke(op.id, session.session_id);
  f.core.updateOperator(op.id, {status: 'disabled'});
  f.restart();
  const done = await f.core.settle(key, settlement);
  assert.equal(done.status, 'settled'); assert.equal(creditCalls, 1);
  assert.deepEqual(await f.core.settle(key, settlement), done);
  assert.equal(f.core.roundStatus(key, query).pending_action, null);
  assert.equal(f.core.roundStatus(key, query).status, 'settled');
  assert.deepEqual(f.core.all('SELECT kind,amount_minor FROM ledger ORDER BY created_at,rowid').map(row => [row.kind, row.amount_minor]), [['debit', '-100'], ['credit', '50']]);
  assert.equal(f.core.reconciliation(op.id).status, 'matched');
  await assert.rejects(f.core.settle(key, {...settlement, payout: '51'}), code('SETTLEMENT_CONFLICT'));
});
