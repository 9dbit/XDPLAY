import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, createHmac} from 'node:crypto';
import {createOperatorClient, OperatorClientError} from '../sdk/operator-client.mjs';

const config = {origin: 'https://core.example', environment: 'sandbox', audience: 'core-client-test',
  keyId: 'st_client_test_key_1234567890', secret: 'test-only-operator-secret-12345678901234567890'};
const now = 1796126400000;
const bound = {environment: 'sandbox', core_deployment_id: config.audience, deployment_id: config.audience};
const reply = (data = {}, status = 200) => new Response(JSON.stringify(data), {status, headers: {'content-type': 'application/json'}});
const error = (code, status = 0, outcomeUnknown = false) => value => value instanceof OperatorClientError && value.code === code && value.status === status && value.outcomeUnknown === outcomeUnknown;

test('exact HMAC v2 vectors bind UTF8 body, encoded path/query, fresh nonce and explicit business key', async () => {
  const calls = []; let sequence = 0;
  const client = createOperatorClient(config, {clock: () => now, nonce: () => 'nonce_vector_0000000' + (++sequence),
    fetchImpl: async (url, options) => { calls.push({url, options}); return reply(bound); }});
  const payload = {game_id: 'uno-luck', player_ref: 'opaque café / + 雪', currency: 'VCOIN'};
  await client.launch(payload, {idempotencyKey: 'same-business-key-001'});
  await client.launch(payload, {idempotencyKey: 'same-business-key-001'});
  await client.transactions({limit: 17, offset: 200});
  await client.usage({from: '2026-12-01T10:00:00.000Z', to: '2026-12-01T11:00:00.000Z'});
  const raw = '{"game_id":"uno-luck","player_ref":"opaque café / + 雪","currency":"VCOIN"}';
  assert.equal(calls[0].options.body, raw);
  assert.equal(calls[1].options.body, raw);
  assert.equal(calls[0].options.headers['Idempotency-Key'], 'same-business-key-001');
  assert.equal(calls[1].options.headers['Idempotency-Key'], 'same-business-key-001');
  assert.notEqual(calls[0].options.headers['X-SoftTech-Nonce'], calls[1].options.headers['X-SoftTech-Nonce']);
  assert.equal(calls[2].url, 'https://core.example/v1/transactions?limit=17&offset=200');
  assert.equal(calls[3].url, 'https://core.example/v1/usage?from=2026-12-01T10%3A00%3A00.000Z&to=2026-12-01T11%3A00%3A00.000Z');
  for (let i = 0; i < calls.length; i++) {
    const {url, options} = calls[i], path = new URL(url).pathname + new URL(url).search;
    const canonical = ['softtech.v2', 'sandbox', 'core-client-test', options.method, path, '1796126400',
      'nonce_vector_0000000' + (i + 1), createHash('sha256').update(options.body ?? '', 'utf8').digest('hex')].join('\n');
    assert.equal(options.headers['X-SoftTech-Signature'], createHmac('sha256', config.secret).update(canonical, 'utf8').digest('hex'));
    assert.equal(options.headers['X-SoftTech-Version'], '2');
    assert.equal(options.redirect, 'error'); assert.equal(options.credentials, 'omit');
  }
  assert.equal(calls[2].options.body, undefined);
  assert.equal(JSON.stringify(client), '{}', 'credentials must not be serializable from the client object');
});

test('configuration and endpoint inputs fail before a request can send credentials', () => {
  for (const patch of [{origin: 'http://core.example'}, {origin: 'https://user:password@core.example'},
    {origin: 'https://core.example/v1'}, {origin: 'https://core.example?x=1'}, {origin: 'https://core.example#fragment'},
    {environment: 'production'}, {environment: 'preproduction'}, {audience: 'https://core.example'},
    {audience: 'short'}, {secret: 'short'}, {keyId: 'bad'}, {timeoutMs: 30001}, {timeoutMs: 0}]) {
    assert.throws(() => createOperatorClient({...config, ...patch}), OperatorClientError);
  }
  let calls = 0;
  const client = createOperatorClient(config, {fetchImpl: async () => { calls++; return reply(); }});
  assert.throws(() => client.launch({game_id: 'uno-luck', player_ref: 'p'}), error('IDEMPOTENCY_KEY_REQUIRED'));
  assert.throws(() => client.launch({game_id: 'uno-luck', player_ref: 'p', balance: '100'}, {idempotencyKey: 'business-key'}), error('INVALID_LAUNCH'));
  assert.throws(() => client.session('../operators'), error('INVALID_RESOURCE_ID'));
  assert.throws(() => client.transactions({limit: 201}), error('INVALID_PAGINATION'));
  assert.throws(() => client.usage({from: '2026-02-31T00:00:00.000Z', to: '2026-12-01T00:00:00.000Z'}), error('INVALID_USAGE_PERIOD'));
  assert.equal(calls, 0);
});

test('upstream faults propagate once without retrying a mutation or including secret-bearing payloads', async () => {
  let calls = 0;
  const client = createOperatorClient(config, {fetchImpl: async () => { calls++; return reply({error: 'IDEMPOTENCY_CONFLICT'}, 409); }});
  await assert.rejects(client.launch({game_id: 'uno-luck', player_ref: 'p'}, {idempotencyKey: 'business-key'}), error('IDEMPOTENCY_CONFLICT', 409));
  assert.equal(calls, 1);
  const offline = createOperatorClient(config, {fetchImpl: async () => { calls++; throw Error('sensitive upstream details ' + config.secret); }});
  let failure;
  try { await offline.launch({game_id: 'uno-luck', player_ref: 'p'}, {idempotencyKey: 'business-key'}); } catch (e) { failure = e; }
  assert.equal(failure.code, 'CORE_UNAVAILABLE'); assert.equal(failure.outcomeUnknown, true);
  assert.equal(calls, 2); assert.equal(String(failure).includes(config.secret), false);
  assert.equal(JSON.stringify(failure).includes(config.secret), false);
  const unavailable = createOperatorClient(config, {fetchImpl: async () => reply({error: 'DEPENDENCY_UNAVAILABLE'}, 503)});
  await assert.rejects(unavailable.revokeSession('ss_test_session'), error('DEPENDENCY_UNAVAILABLE', 503, true));
});

test('one bounded deadline covers fetch and body; timeout preserves unknown mutation outcome', async () => {
  let calls = 0, signal;
  const client = createOperatorClient({...config, timeoutMs: 10}, {fetchImpl: (_url, options) => {
    calls++; signal = options.signal; return new Promise(() => {});
  }});
  await assert.rejects(client.launch({game_id: 'uno-luck', player_ref: 'p'}, {idempotencyKey: 'business-key'}), error('REQUEST_TIMEOUT', 0, true));
  assert.equal(calls, 1); assert.equal(signal.aborted, true);
  const slowBody = createOperatorClient({...config, timeoutMs: 10}, {fetchImpl: async () => new Response(new ReadableStream({start() {}}))});
  await assert.rejects(slowBody.games(), error('REQUEST_TIMEOUT'));
});

test('oversized, malformed and wrong-audience replies fail closed without a fallback', async () => {
  const oversized = createOperatorClient(config, {fetchImpl: async () => new Response('x', {headers: {'content-length': '1048577'}})});
  await assert.rejects(oversized.games(), error('CORE_RESPONSE_TOO_LARGE'));
  const malformed = createOperatorClient(config, {fetchImpl: async () => new Response('{')});
  await assert.rejects(malformed.games(), error('INVALID_CORE_RESPONSE', 200));
  const wrong = createOperatorClient(config, {fetchImpl: async () => reply({...bound, core_deployment_id: 'core-wrong-audience'})});
  await assert.rejects(wrong.launch({game_id: 'uno-luck', player_ref: 'p'}, {idempotencyKey: 'business-key'}), error('CORE_BINDING_MISMATCH', 200, true));
});

test('API identity binds a fresh challenge to this credential and deployment', async () => {
  let first;
  let stale = false;
  const client = createOperatorClient(config, {fetchImpl: async (url, options) => {
    assert.equal(url, config.origin + '/v1/api-identity');
    const {challenge} = JSON.parse(options.body);
    if (!first) first = challenge;
    const message = ['xdplay.api-identity.v1', config.environment, config.audience, config.keyId, stale ? first : challenge].join('\n');
    return reply({...bound, signature: createHmac('sha256',config.secret).update(message).digest('hex')});
  }});
  assert.deepEqual(await client.verifyApi(),{environment:config.environment,deployment_id:config.audience});
  stale = true;
  await assert.rejects(client.verifyApi(),error('INVALID_CORE_IDENTITY'));
});
