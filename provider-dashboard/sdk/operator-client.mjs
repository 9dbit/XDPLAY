// Node-only backend client for the protected /v1 API. Never import into browser
// bundles or send this client's credentials, headers or launch tokens to logs.
import {createHash, createHmac, randomBytes, timingSafeEqual} from 'node:crypto';

const MAX_RESPONSE_BYTES = 1024 * 1024;
export class OperatorClientError extends Error {
  constructor(code, {status = 0, outcomeUnknown = false} = {}) {
    super(code); this.name = 'OperatorClientError'; this.code = code;
    this.status = status; this.outcomeUnknown = outcomeUnknown;
  }
}
const invalid = code => { throw new OperatorClientError(code); };
const text = (value, max = 120) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value);
const iso = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
  Number.isSafeInteger(Date.parse(value)) && new Date(value).toISOString() === value;
function resourceId(value, prefix) {
  if (typeof value !== 'string' || !new RegExp('^' + prefix + '_[A-Za-z0-9_-]{1,124}$').test(value)) invalid('INVALID_RESOURCE_ID');
  return value;
}
function page(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options) || Object.keys(options).some(key => !['limit', 'offset'].includes(key))) invalid('INVALID_PAGINATION');
  const query = new URLSearchParams();
  for (const key of ['limit', 'offset']) if (options[key] !== undefined) {
    const n = options[key];
    if (!Number.isSafeInteger(n) || n < (key === 'limit' ? 1 : 0) || key === 'limit' && n > 200) invalid('INVALID_PAGINATION');
    query.set(key, String(n));
  }
  return query.size ? '?' + query.toString() : '';
}
async function responseText(response) {
  const length = response.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_RESPONSE_BYTES)) {
    await response.body?.cancel(); invalid('CORE_RESPONSE_TOO_LARGE');
  }
  if (!response.body) return '';
  const reader = response.body.getReader(), chunks = []; let bytes = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read(); if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) { await reader.cancel(); invalid('CORE_RESPONSE_TOO_LARGE'); }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, bytes).toString('utf8');
  } finally { reader.releaseLock(); }
}

/** No automatic retry. After an unknown launch outcome, retry explicitly with
 * the original payload and business idempotency key; this creates a fresh HMAC.
 * fetchImpl/clock/nonce are dependency hooks for trusted server-side tests only.
 */
export function createOperatorClient({origin, keyId, secret, environment, audience, timeoutMs = 10000} = {},
  {fetchImpl = globalThis.fetch, clock = Date.now, nonce = () => randomBytes(24).toString('hex')} = {}) {
  if (typeof window !== 'undefined' || !globalThis.process?.versions?.node) invalid('NODE_BACKEND_REQUIRED');
  let base; try { base = new URL(origin); } catch { invalid('INVALID_CORE_ORIGIN'); }
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash) invalid('INVALID_CORE_ORIGIN');
  if (environment !== 'sandbox') invalid('SANDBOX_CREDENTIAL_REQUIRED');
  if (typeof audience !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{7,99}$/.test(audience)) invalid('INVALID_CORE_AUDIENCE');
  if (typeof keyId !== 'string' || !/^st_[A-Za-z0-9_-]{16,80}$/.test(keyId) || typeof secret !== 'string' || secret.length < 32 || secret.length > 256) invalid('INVALID_OPERATOR_CREDENTIAL');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) invalid('INVALID_TIMEOUT');
  if (typeof fetchImpl !== 'function' || typeof clock !== 'function' || typeof nonce !== 'function') invalid('INVALID_TRANSPORT');
  const coreOrigin = base.origin;

  async function call(path, {body, idempotencyKey, bind = false} = {}) {
    const method = body === undefined ? 'GET' : 'POST', raw = body === undefined ? '' : JSON.stringify(body);
    if (Buffer.byteLength(raw, 'utf8') > 65536) invalid('REQUEST_TOO_LARGE');
    const now = clock(), unique = nonce();
    if (!Number.isSafeInteger(now) || now < 0 || typeof unique !== 'string' || !/^[A-Za-z0-9_-]{16,80}$/.test(unique)) invalid('INVALID_SIGNING_INPUT');
    const timestamp = String(Math.floor(now / 1000));
    if (!/^\d{10,11}$/.test(timestamp)) invalid('INVALID_SIGNING_INPUT');
    const canonical = ['softtech.v2', environment, audience, method, path, timestamp, unique,
      createHash('sha256').update(raw, 'utf8').digest('hex')].join('\n');
    const headers = {'X-SoftTech-Key': keyId, 'X-SoftTech-Version': '2',
      'X-SoftTech-Environment': environment, 'X-SoftTech-Audience': audience,
      'X-SoftTech-Timestamp': timestamp, 'X-SoftTech-Nonce': unique,
      'X-SoftTech-Signature': createHmac('sha256', secret).update(canonical, 'utf8').digest('hex'),
      ...(body === undefined ? {} : {'Content-Type': 'application/json'}),
      ...(idempotencyKey === undefined ? {} : {'Idempotency-Key': idempotencyKey})};
    const controller = new AbortController(); let timer;
    const deadline = new Promise((_, reject) => { timer = setTimeout(() => {
      controller.abort(); reject(new OperatorClientError('REQUEST_TIMEOUT', {outcomeUnknown: method === 'POST'}));
    }, timeoutMs); });
    try {
      return await Promise.race([deadline, (async () => {
        const response = await fetchImpl(coreOrigin + path, {method, headers, redirect: 'error',
          credentials: 'omit', signal: controller.signal, ...(body === undefined ? {} : {body: raw})});
        const encoded = await responseText(response); let data;
        try { data = JSON.parse(encoded); } catch { throw new OperatorClientError(response.ok ? 'INVALID_CORE_RESPONSE' : 'CORE_HTTP_ERROR',
          {status: response.status, outcomeUnknown: method === 'POST'}); }
        if (!response.ok) throw new OperatorClientError(typeof data?.error === 'string' && /^[A-Z0-9_]{3,80}$/.test(data.error) ? data.error : 'CORE_HTTP_ERROR',
          {status: response.status, outcomeUnknown: method === 'POST' && response.status >= 500});
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new OperatorClientError('INVALID_CORE_RESPONSE', {status: response.status, outcomeUnknown: method === 'POST'});
        if (bind && (data.environment !== environment || (data.core_deployment_id ?? data.deployment_id) !== audience ||
          data.core_deployment_id !== undefined && data.deployment_id !== undefined && data.core_deployment_id !== data.deployment_id)) {
          throw new OperatorClientError('CORE_BINDING_MISMATCH', {status: response.status, outcomeUnknown: method === 'POST'});
        }
        return data;
      })()]);
    } catch (error) {
      if (error instanceof OperatorClientError) {
        if (method === 'POST' && error.code === 'CORE_RESPONSE_TOO_LARGE') error.outcomeUnknown = true;
        throw error;
      }
      throw new OperatorClientError(controller.signal.aborted ? 'REQUEST_TIMEOUT' : 'CORE_UNAVAILABLE', {outcomeUnknown: method === 'POST'});
    } finally { clearTimeout(timer); }
  }

  return Object.freeze({
    games: () => call('/v1/games'),
    verifyApi: async () => {
      const challenge = randomBytes(24).toString('hex');
      const data = await call('/v1/api-identity', {body: {challenge}, bind: true});
      const message = ['xdplay.api-identity.v1', environment, audience, keyId, challenge].join('\n');
      const expected = createHmac('sha256', secret).update(message).digest();
      if (typeof data.signature !== 'string' || !/^[a-f0-9]{64}$/.test(data.signature) ||
          !timingSafeEqual(expected, Buffer.from(data.signature, 'hex'))) invalid('INVALID_CORE_IDENTITY');
      return {environment, deployment_id: audience};
    },
    recentVerifications: player => {
      if (!text(player,150)) invalid('INVALID_PLAYER_REF');
      return call('/v1/round-verifications', {body:{player_ref:player},bind:true});
    },
    roundVerification: id => call('/v1/rounds/' + resourceId(id, 'rd') + '/verification', {body: {}}),
    schema: () => call('/v1/openapi.json'),
    launch: (input, {idempotencyKey} = {}) => {
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['game_id', 'player_ref', 'currency', 'return_url'].includes(key)) ||
          !text(input.game_id) || !text(input.player_ref) || input.currency !== undefined && !text(input.currency, 12) || input.return_url !== undefined && !text(input.return_url, 8000)) invalid('INVALID_LAUNCH');
      if (typeof idempotencyKey !== 'string' || !/^[\x21-\x7e]{8,100}$/.test(idempotencyKey)) invalid('IDEMPOTENCY_KEY_REQUIRED');
      const body = {game_id: input.game_id, player_ref: input.player_ref,
        ...(input.currency === undefined ? {} : {currency: input.currency}),
        ...(input.return_url === undefined ? {} : {return_url: input.return_url})};
      return call('/v1/game-launches', {body, idempotencyKey, bind: true});
    },
    sessions: options => call('/v1/sessions' + page(options)),
    session: id => call('/v1/sessions/' + resourceId(id, 'ss'), {bind: true}),
    resumeSession: (id, game, player) => call('/v1/sessions/' + resourceId(id,'ss') + '/resume',
      {body:{game_id:game,player_ref:player},bind:true}),
    revokeSession: id => call('/v1/sessions/' + resourceId(id, 'ss') + '/revoke', {body: {}}),
    round: id => call('/v1/rounds/' + resourceId(id, 'rd')),
    transactions: options => call('/v1/transactions' + page(options)),
    reconciliation: () => call('/v1/reconciliation'),
    invoiceBasis: ({from, to, offset = 0} = {}) => {
      if (!iso(from) || !iso(to)) invalid('INVALID_USAGE_PERIOD');
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000) invalid('INVALID_USAGE_DETAIL');
      const query = new URLSearchParams({from, to, detail: 'rounds', offset: String(offset)});
      return call('/v1/usage?' + query, {bind: true});
    },
    usage: ({from, to} = {}) => {
      if (!iso(from) || !iso(to)) invalid('INVALID_USAGE_PERIOD');
      return call('/v1/usage?' + new URLSearchParams({from, to}), {bind: true});
    }
  });
}
