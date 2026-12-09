import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {ReferenceWallet} from '../wallet.mjs';
import {createCredentialStore} from '../operator-credentials.mjs';
import {createSandboxAdapter} from '../operator-adapter.mjs';

test('admin sandbox credentials are verified, isolated, durable and used by the adapter', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'wetube-config-'));
  const token = () => randomBytes(32).toString('hex');
  const key = () => 'st_' + randomBytes(18).toString('hex');
  const operator = 'op_wetube';
  const env = {
    WALLET_ENVIRONMENT:'sandbox', WALLET_DEPLOYMENT_ID:'wallet_test', WALLET_CORE_AUDIENCE:'sandbox_core',
    WALLET_MASTER_KEY:token(), WALLET_ADMIN_TOKEN:token(), WALLET_DB_PATH:path.join(dir,'pilot.sqlite'),
    WETUBE_GAME_ZONE_CONFIG_TOKEN:token(), WETUBE_ADAPTER_TOKEN:token(),
    WETUBE_GAME_ZONE_URL:'https://wetube.example/game', WALLET_PILOT_PLAYER_REF:'qa',
    XDPLAY_OPERATOR_ID:operator, WALLET_PILOT_OPERATOR_ID:operator, XDPLAY_AUDIENCE:'sandbox_core',
    XDPLAY_KEY_ID:key(), XDPLAY_CLIENT_SECRET:token(),
  };
  let wallet = new ReferenceWallet({env});
  t.after(() => {wallet.close();rmSync(dir,{recursive:true,force:true});});
  const candidate = {key_id:key(), secret:token(), revision:0, actor:randomUUID()};
  let identityVerified = false;
  const factory = ({keyId,secret}) => ({
    verifyApi:async()=>{if (!identityVerified) throw Error('INVALID_CORE_IDENTITY');},
    games:async()=>({games:[{id:keyId,enabled:true,maintenance:false,operator_mode:'sandbox'}]}),
    usage:async()=>({operator_id:secret===candidate.secret?operator:'op_other',environment:'sandbox',core_deployment_id:env.XDPLAY_AUDIENCE}),
  });
  let store = createCredentialStore(env,wallet,factory);
  for (const value of [undefined, 'Bearer '+env.WETUBE_ADAPTER_TOKEN, 'Bearer '+env.WALLET_ADMIN_TOKEN]) {
    assert.throws(()=>store.authorize(value), /CONFIG_ACCESS_REQUIRED/);
  }
  store.authorize('Bearer '+env.WETUBE_GAME_ZONE_CONFIG_TOKEN);
  assert.deepEqual(store.status(),{key_suffix:env.XDPLAY_KEY_ID.slice(-4),revision:0});
  await assert.rejects(store.apply(candidate,true),/VERIFICATION_UNAVAILABLE/);
  assert.equal(store.status().revision,0);
  identityVerified = true;
  await store.apply(candidate,false);
  assert.equal(wallet.get('SELECT count(*) AS n FROM xdplay_credentials').n,0);
  await assert.rejects(store.apply({...candidate,secret:token()},true),/OPERATOR_MISMATCH/);
  await assert.rejects(store.apply({...candidate,key_id:'wrong'},true),/INVALID_CREDENTIAL_INPUT/);
  const results = await Promise.allSettled([store.apply(candidate,true),store.apply(candidate,true)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.match(results.find(r=>r.status==='rejected').reason.message,/CREDENTIAL_VERSION_CHANGED/);
  const row=wallet.get('SELECT * FROM xdplay_credentials');
  assert.equal(wallet.open(row.secret_box),candidate.secret);
  assert.equal(JSON.parse(wallet.get("SELECT detail_json FROM audit WHERE event='operator.credentials.updated'").detail_json).actor,candidate.actor);
  assert.ok(!JSON.stringify(row).includes(candidate.secret));
  wallet.close();
  wallet = new ReferenceWallet({env});
  store = createCredentialStore(env,wallet,factory);
  assert.deepEqual(store.status(),{key_suffix:candidate.key_id.slice(-4),revision:1});
  const adapter = createSandboxAdapter(env,undefined,store);
  assert.equal((await adapter.games())[0].id,candidate.key_id);
  assert.equal(wallet.get('SELECT count(*) AS n FROM ledger').n,0);
});
