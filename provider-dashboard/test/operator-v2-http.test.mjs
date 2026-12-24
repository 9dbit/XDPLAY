import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash, createHmac, randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {mkdtemp, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {catalog} from '../lib/catalog.mjs';
import {createOperatorGameDisplay} from '../sdk/game-display.mjs';
import {createOperatorClient} from '../sdk/operator-client.mjs';

const random = () => randomBytes(24).toString('hex');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function freePort() {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
function signed(path, credential, {body, engine = false, method = body === undefined ? 'GET' : 'POST',
  idempotencyKey, audience = 'core-operator-http-test', environment = 'sandbox'} = {}) {
  const raw = body === undefined ? '' : JSON.stringify(body), timestamp = String(Math.floor(Date.now() / 1000)), nonce = random();
  const digest = createHash('sha256').update(raw).digest('hex'), prefix = engine ? 'X-Agency-' : 'X-SoftTech-';
  const canonical = [engine ? 'agency.v2' : 'softtech.v2', environment, audience, method, path, timestamp, nonce, digest].join('\n');
  return {method, headers: {[prefix + 'Key']: credential.key_id ?? credential.id,
    [prefix + 'Timestamp']: timestamp, [prefix + 'Nonce']: nonce,
    [prefix + 'Signature']: createHmac('sha256', credential.secret).update(canonical).digest('hex'),
    [prefix + 'Version']: '2', [prefix + 'Environment']: environment, [prefix + 'Audience']: audience,
    ...(body !== undefined ? {'Content-Type': 'application/json'} : {}),
    ...(idempotencyKey ? {'Idempotency-Key': idempotencyKey} : {})}, ...(body !== undefined ? {body: raw} : {})};
}

test('real HTTP HMAC v2 launches, settles and reconciles all five Core games with protected identities', {timeout: 45000}, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'xdplay-operator-v2-http-')),
    port = await freePort(), origin = 'http://127.0.0.1:' + port;
  const engines = catalog.map(game => ({id: 'engine-' + game.id, game: game.id, secret: random(), protocol_version: 2}));
  const env = {...process.env, NODE_ENV: 'test', PORT: String(port), CORE_DB_PATH: join(dir, 'core.sqlite'),
    CORE_ENVIRONMENT: 'sandbox', CORE_DEPLOYMENT_ID: 'core-operator-http-test', CORE_OPERATOR_V2_ENABLED: 'true',
    PANEL_ADMIN_PASSWORD: random(), PANEL_AUDITOR_PASSWORD: random(), PANEL_SESSION_SECRET: random(),
    CORE_ENGINE_KEYS_JSON: JSON.stringify(engines), CORE_PUBLIC_ORIGIN: origin, OFFSITE_BACKUP_ENABLED: 'false',
    ...Object.fromEntries(catalog.map(game => [game.env, origin]))};
  for (const key of Object.keys(env)) if (key.startsWith('RAILWAY_') || key.startsWith('CORE_V2_') || key.startsWith('CORE_QUALIFICATION_')) delete env[key];
  const child = spawn(process.execPath, ['server.mjs'], {cwd: fileURLToPath(new URL('../', import.meta.url)), env,
    stdio: ['ignore', 'pipe', 'pipe']});
  let logs = ''; child.stdout.on('data', x => logs += x); child.stderr.on('data', x => logs += x);
  const json = async (response, status = 200) => { const payload = await response.json(); assert.equal(response.status, status, JSON.stringify(payload)); return payload; };
  try {
    let healthy = false;
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) break;
      try { if ((await fetch(origin + '/health')).ok) { healthy = true; break; } } catch {}
      await pause(100);
    }
    assert.equal(healthy, true, logs);
    const login = await fetch(origin + '/api/login', {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({role: 'admin', password: env.PANEL_ADMIN_PASSWORD})});
    const loginData = await json(login), headers = {'Content-Type': 'application/json',
      Cookie: login.headers.get('set-cookie').split(';')[0], 'X-CSRF-Token': loginData.csrf};
    const settings = {transaction: {code: 'VCOIN', scale: 2},
      display: {code: 'IDR', scale: 0, symbol: 'Rp', rate: {numerator: '3', denominator: '2'}},
      locale: 'id-ID', rounding: 'HALF_EVEN'};
    const create = name => fetch(origin + '/api/operators', {method: 'POST', headers, body: JSON.stringify({name,
      games: catalog.map(game => game.id), protocol_version: 2, currency: 'VCOIN', scale: 2,
      initial_minor: '1000000', currency_display: settings})}).then(response => json(response, 201));
    const a = await create('HTTP sandbox A'), b = await create('HTTP sandbox B');
    // Only this test transport maps the SDK's HTTPS origin to the loopback real
    // Core process. Path, query, body and signed headers are transmitted intact.
    const sdk = credential => createOperatorClient({origin: 'https://core-http-test.example',
      keyId: credential.key_id, secret: credential.secret, environment: credential.environment, audience: credential.audience},
      {fetchImpl: (url, options) => { const u = new URL(url); return fetch(origin + u.pathname + u.search, options); }});
    const clientA = sdk(a.credential), clientB = sdk(b.credential);
    const request = (path, body, engine) => fetch(origin + path, signed(path, engine || a.credential, {body, engine: !!engine})).then(response => json(response));
    const games = await clientA.games();
    assert.deepEqual(games.games.map(game => game.id).sort(), catalog.map(game => game.id).sort());
    const unauthenticated = await fetch(origin + '/api/v4/agency-game/round-status', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'});
    assert.equal(unauthenticated.status, 401);
    const wrongAudience = await fetch(origin + '/v1/games', signed('/v1/games', a.credential, {audience: 'core-other-audience'}));
    assert.equal(wrongAudience.status, 401);
    const replay = signed('/v1/games', a.credential);
    assert.equal((await fetch(origin + '/v1/games', replay)).status, 200);
    assert.equal((await fetch(origin + '/v1/games', replay)).status, 409);
    let first;
    for (const engine of engines) {
      const path = '/v1/game-launches', body = {game_id: engine.game, player_ref: 'opaque-http-player', currency: 'VCOIN'}, idempotencyKey = 'launch-http-' + engine.game;
      const launch = await clientA.launch(body, {idempotencyKey});
      const duplicate = await clientA.launch(body, {idempotencyKey});
      assert.deepEqual(duplicate, launch);
      assert.equal((await clientA.session(launch.session_id)).id, launch.session_id);
      const token = new URLSearchParams(new URL(launch.launch_url).hash.slice(1)).get('xdplay_launch');
      const session = await request('/api/v4/agency-game/redeem', {token, request_id: 'redeem-http-' + engine.game}, engine);
      const options = {gameId: engine.game, operatorId: a.operator.id, sessionId: session.session_id,
        coreDeploymentId: 'core-operator-http-test'};
      const display = createOperatorGameDisplay(session, options);
      assert.equal(display.format('1001'), 'Rp 1.502');
      if (!first) first = {session, engine, display};
      else { assert.equal(session.xdplay_player_id, first.session.xdplay_player_id); assert.equal(session.player_fingerprint, first.session.player_fingerprint); }
      const status = await request('/api/v4/agency-game/status', {tenant_id: a.operator.id, session_id: session.session_id}, engine);
      assert.deepEqual(createOperatorGameDisplay(status, options).snapshot, display.snapshot);
      const scope = {tenant_id: a.operator.id, session_id: session.session_id, round_ref: 'round-http-' + engine.game};
      const round = await request('/api/v4/agency-game/reserve', {...scope, stake: '500', max_payout: '1000'}, engine);
      assert.equal(round.status, 'reserved'); assert.equal(round.stake, '500');
      const pending = await request('/api/v4/agency-game/round-status', scope, engine);
      assert.equal(pending.pending_action, null); assert.equal(pending.payout, null);
      const settlement = {tenant_id: a.operator.id, round_id: round.id, payout: '100', evidence: 'authoritative-http-test-' + engine.game};
      const settled = await request('/api/v4/agency-game/settle', settlement, engine);
      assert.deepEqual(await request('/api/v4/agency-game/settle', settlement, engine), settled);
      assert.equal((await request('/api/v4/agency-game/round-status', scope, engine)).status, 'settled');
      const other = await fetch(origin + '/v1/sessions/' + session.session_id, signed('/v1/sessions/' + session.session_id, b.credential));
      assert.equal(other.status, 404);
      const badBinding = await fetch(origin + '/api/v4/agency-game/round-status', signed('/api/v4/agency-game/round-status', engine,
        {engine: true, body: {...scope, tenant_id: b.operator.id}}));
      assert.equal(badBinding.status, 404);
    }
    const reconciliation = await clientA.reconciliation();
    assert.equal(reconciliation.status, 'matched'); assert.equal(reconciliation.rounds_checked, 5);
    assert.equal((await clientA.sessions({limit: 200, offset: 0})).data.length, 5);
    assert.equal((await clientA.transactions({limit: 200, offset: 0})).data.length, 11);
    const period = new URLSearchParams({from: new Date(Date.now() - 60000).toISOString(), to: new Date().toISOString()});
    const usagePath = '/v1/usage?' + period;
    const usage = await clientA.usage(Object.fromEntries(period));
    assert.equal(usage.commercial_invoice_eligible, false);
    assert.equal(usage.games.length, 5);
    assert.deepEqual(usage.totals, {settled_rounds: 5, coin_played_minor: '2500', payout_minor: '500', draft_fee_minor: '500'});
    const detail = await clientA.invoiceBasis(Object.fromEntries(period));
    assert.deepEqual(detail.totals, usage.totals);
    assert.equal(detail.evidence.total, 5);
    assert.equal(detail.evidence.next_offset, null);
    assert.equal(detail.evidence.rounds.length, 5);
    const entries = (await clientA.transactions({limit: 200})).data;
    for (const line of detail.evidence.rounds) {
      const debit = entries.find(e => e.reference === line.reserve_reference);
      const credit = entries.find(e => e.reference === line.settlement_reference);
      assert.equal(debit.amount_minor, '-' + line.stake_minor);
      assert.equal(credit.amount_minor, line.payout_minor);
      assert.equal(debit.round_id, line.round_id);
      assert.equal(credit.session_id, line.session_id);
    }
    const repeat = await clientA.invoiceBasis(Object.fromEntries(period));
    assert.equal(repeat.evidence.digest, detail.evidence.digest);
    const foreign = await clientB.invoiceBasis(Object.fromEntries(period));
    assert.equal(foreign.evidence.total, 0);
    assert.notEqual(foreign.evidence.digest, detail.evidence.digest);
    const otherUsage = await clientB.usage(Object.fromEntries(period));
    assert.equal(otherUsage.totals.settled_rounds, 0);
    assert.equal((await fetch(origin + '/v1/usage', signed('/v1/usage', a.credential))).status, 422);
    const duplicatePeriod = usagePath + '&from=' + encodeURIComponent(period.get('from'));
    assert.equal((await fetch(origin + duplicatePeriod, signed(duplicatePeriod, a.credential))).status, 422);
    const updated = await json(await fetch(origin + '/api/operators/' + a.operator.id, {method: 'POST', headers,
      body: JSON.stringify({currency_display: {...settings, expected_version: 1, display: {...settings.display, rate: {numerator: '5', denominator: '2'}}}})}));
    assert.equal(updated.currency_display.version, 2);
    const old = await request('/api/v4/agency-game/status', {tenant_id: a.operator.id, session_id: first.session.session_id}, first.engine);
    assert.equal(createOperatorGameDisplay(old, {gameId: first.engine.game}).snapshot.currency_display.version, 1);
    const stale = await fetch(origin + '/api/operators/' + a.operator.id, {method: 'POST', headers,
      body: JSON.stringify({currency_display: {...settings, expected_version: 1}})});
    assert.equal(stale.status, 409);
    const release = await json(await fetch(origin + '/api/release-control', {headers}));
    assert.equal(release.production_enabled, false);
    assert.equal((await clientA.revokeSession(first.session.session_id)).status, 'revoked');
  } finally {
    child.kill('SIGTERM');
    await new Promise(resolve => { if (child.exitCode !== null || child.signalCode !== null) resolve(); else {
      child.once('exit', resolve); setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 3000).unref(); } });
    child.stdout.destroy(); child.stderr.destroy(); await rm(dir, {recursive: true, force: true});
  }
});
