import {createHash, timingSafeEqual} from 'node:crypto';
import {createOperatorClient} from '../provider-dashboard/sdk/operator-client.mjs';
import {WalletFault} from './wallet.mjs';

const deny = (status, code) => { throw new WalletFault(status, code); };
const digest = text => createHash('sha256').update(text).digest();

export function createCredentialStore(env, wallet, clientFactory = createOperatorClient) {
  const operator = env.XDPLAY_OPERATOR_ID;
  if (env.WALLET_ENVIRONMENT !== 'sandbox' || !operator || operator !== env.WALLET_PILOT_OPERATOR_ID)
    throw Error('Invalid sandbox operator');
  wallet.db.exec(`CREATE TABLE IF NOT EXISTS xdplay_credentials (
    operator_id TEXT PRIMARY KEY, key_id TEXT NOT NULL, secret_box TEXT NOT NULL, revision INTEGER NOT NULL
  )`);
  function saved() {
    return wallet.get('SELECT * FROM xdplay_credentials WHERE operator_id=?', operator);
  }
  function client(keyId, secret) {
    return clientFactory({origin: env.XDPLAY_CORE_ORIGIN, environment: 'sandbox', audience: env.XDPLAY_AUDIENCE, keyId, secret});
  }
  function status() {
    const row = saved();
    const key = row?.key_id || (env.XDPLAY_CLIENT_SECRET && env.XDPLAY_KEY_ID);
    return {key_suffix: key ? key.slice(-4) : null, revision: row?.revision ?? 0};
  }
  return {
    authorize(header) {
      const token = env.WETUBE_GAME_ZONE_CONFIG_TOKEN;
      if (!token || token.length < 40 || token === env.WETUBE_ADAPTER_TOKEN || token === env.WALLET_ADMIN_TOKEN)
        deny(503, 'CONFIG_ACCESS_UNAVAILABLE');
      if (typeof header !== 'string' || !timingSafeEqual(digest(header), digest('Bearer ' + token)))
        deny(401, 'CONFIG_ACCESS_REQUIRED');
    },
    status,
    current() {
      const row = saved();
      return row ? client(row.key_id, wallet.open(row.secret_box)) : client(env.XDPLAY_KEY_ID, env.XDPLAY_CLIENT_SECRET);
    },
    async apply(input, persist) {
      const {key_id, secret, revision, actor} = input;
      if (typeof key_id !== 'string' || !/^st_[A-Za-z0-9_-]{16,80}$/.test(key_id) ||
          typeof secret !== 'string' || secret.length < 32 || secret.length > 256 ||
          typeof actor !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(actor) ||
          !Number.isSafeInteger(revision) || revision < 0) deny(422, 'INVALID_CREDENTIAL_INPUT');
      const candidate = client(key_id, secret);
      const end = wallet.clock() - 60000;
      try {
        await candidate.verifyApi();
        const [catalog, usage] = await Promise.all([candidate.games(), candidate.usage({
          from: new Date(end-1000).toISOString(), to: new Date(end).toISOString(),
        })]);
        if (usage.operator_id !== operator || usage.environment !== 'sandbox' ||
            usage.core_deployment_id !== env.XDPLAY_AUDIENCE || !Array.isArray(catalog.games))
          deny(422, 'OPERATOR_MISMATCH');
      } catch (error) {
        if (error instanceof WalletFault) throw error;
        if ([401,403].includes(error.status)) deny(422, 'CREDENTIAL_REJECTED');
        deny(503, 'VERIFICATION_UNAVAILABLE');
      }
      if (persist) await wallet.durable(() => wallet.transaction(() => {
        if (status().revision !== revision) deny(409, 'CREDENTIAL_VERSION_CHANGED');
        wallet.run(`INSERT INTO xdplay_credentials VALUES(?,?,?,?) ON CONFLICT(operator_id) DO UPDATE SET
          key_id=excluded.key_id, secret_box=excluded.secret_box, revision=excluded.revision`,
          operator, key_id, wallet.seal(secret), revision+1);
        wallet.audit('operator.credentials.updated', operator, {actor, revision: revision+1});
      }));
      return status();
    },
  };
}
