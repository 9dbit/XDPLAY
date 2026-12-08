import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {PGlite} from '@electric-sql/pglite';
import {createWalletServer} from '../server.mjs';
import {walletHeaders} from '../wallet.mjs';
import {createCoinPolicy, WeTubeCoins} from '../wetube-coins.mjs';

const fixture=`CREATE SCHEMA commerce;
  CREATE TABLE commerce.user_coins(user_id uuid PRIMARY KEY,reward_balance integer NOT NULL DEFAULT 0,purchased_balance integer NOT NULL DEFAULT 0);
  CREATE TABLE commerce.coin_ledger(id uuid PRIMARY KEY,user_id uuid NOT NULL,type text CONSTRAINT coin_ledger_type_check CHECK(type IN ('purchase','task')),reward_delta integer,purchased_delta integer,reference_id uuid,dedup_key text UNIQUE);`;
const receiptFixture=`CREATE TABLE commerce.game_coin_receipts(operator_id text,transaction_id text,round_id text,session_id text,game_id text,player_ref text,user_id uuid,
  action text,reserve_source text,movement_source text,original_transaction_id text,amount integer,result jsonb,ledger_id uuid REFERENCES commerce.coin_ledger(id),
  created_at timestamptz DEFAULT clock_timestamp(),PRIMARY KEY(operator_id,transaction_id),UNIQUE(operator_id,round_id,action));`;
const secret=()=>randomBytes(32).toString('hex');

test('Currency source selection through admin and signed wallet callbacks',async t=>{
  const db=new PGlite();const dir=mkdtempSync(join(tmpdir(),'wetube-coins-'));
  t.after(async()=>{await db.close();rmSync(dir,{recursive:true,force:true});});
  await db.exec(fixture);
  if(process.env.WETUBE_TEST_COIN_MIGRATION) {
    await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE admin; CREATE ROLE viewer;');
    await db.exec(readFileSync(process.env.WETUBE_TEST_COIN_MIGRATION,'utf8'));
  } else {
    await db.exec('ALTER TABLE commerce.coin_ledger DROP CONSTRAINT coin_ledger_type_check;'+receiptFixture);
  }
  const query=db.query.bind(db);
  const pool={query,connect:async()=>({query,release(){}})};
  const user=randomUUID(),finance=randomUUID(),auditor=randomUUID();
  const op='op_wetube', player='pilot', session='ss_abc';
  await query('INSERT INTO commerce.user_coins VALUES($1,20,100)',[user]);
  const balances=async()=> (await query('SELECT purchased_balance,reward_balance FROM commerce.user_coins WHERE user_id=$1',[user])).rows[0];
  const env={WALLET_DB_PATH:join(dir,'wallet.sqlite'),WALLET_ENVIRONMENT:'sandbox',WALLET_DEPLOYMENT_ID:'test_pilot',
    WALLET_CORE_AUDIENCE:'core_test',WALLET_MASTER_KEY:secret(),WALLET_ADMIN_TOKEN:secret(),WALLET_PILOT_OPERATOR_ID:op,
    WALLET_PILOT_CALLBACK_SECRET:secret(),WALLET_PILOT_CURRENCY:'VCOIN',WALLET_PILOT_SCALE:'0',WALLET_PILOT_OPENING_MINOR:'1000',
    WALLET_PILOT_PLAYER_REF:player,WETUBE_ADAPTER_TOKEN:secret(),XDPLAY_OPERATOR_ID:op,WETUBE_GAME_ZONE_CONFIG_TOKEN:secret(),
    WETUBE_GAME_ZONE_STAFF:JSON.stringify({[finance]:['finance'],[auditor]:['auditor']}),WETUBE_GAME_ZONE_URL:'https://example.test/game'};
  const {wallet,server}=createWalletServer({env,coinPool:pool});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='http://127.0.0.1:'+server.address().port;
  async function post(path,data,headers) {
    const response=await fetch(origin+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(data)});
    return {code:response.status,data:await response.json()};
  }
  const adminHeaders=actor=>({authorization:'Bearer '+env.WETUBE_GAME_ZONE_CONFIG_TOKEN,'x-wetube-actor':actor});
  const set=(coin_source,revision,actor=finance,currency_mode='existing')=>post('/integration/workspace/change',{action:'coin_source',input:{coin_source,currency_mode,revision,reason:'QA wallet'}},adminHeaders(actor));
  async function cb(action,round='r1',amount='25',extra={}) {
    const path='/wallet/'+action,p={operator_id:op,currency:'VCOIN',scale:0,player_ref:player,round_id:round,
      session_id:session,game_id:'uno-luck',transaction_id:round+'-'+action,amount_minor:amount,...extra};
    return post(path,p,walletHeaders({secret:env.WALLET_PILOT_CALLBACK_SECRET,operatorId:op,environment:'sandbox',audience:'core_test',pathname:path,body:JSON.stringify(p)}));
  }
  const readPolicy=()=>post('/integration/workspace/read',{view:'currencies',filters:{}},adminHeaders(auditor));
  const initial=(await readPolicy()).data.tables[0].rows[0];
  assert.equal(initial.currency_mode,null);
  assert.equal((await cb('balance')).code,409);
  assert.equal((await set('purchased',0,finance,'new')).code,422);
  const legacyChange=revision=>post('/integration/workspace/change',
    {action:'coin_source',input:{coin_source:'purchased',revision,reason:'Older staff client'}},adminHeaders(finance));
  assert.equal((await legacyChange(0)).code,422);
  assert.equal((await set('combined',0)).code,422);
  assert.equal((await set('purchased',0,auditor)).code,403);
  assert.equal((await set('purchased',0)).code,200);
  assert.equal((await readPolicy()).data.tables[0].rows[0].currency_mode,'existing');
  const manual=await post('/integration/workspace/change',{action:'currency',input:{reason:'QA wallet'}},adminHeaders(finance));
  assert.equal(manual.code,409);
  const actions=(await post('/integration/workspace/access',{},adminHeaders(finance))).data.actions;
  assert.ok(!actions.includes('currency'));
  assert.equal((await cb('debit')).code,403);
  // The production request path obtains this mapping from a verified WeTube viewer and a signed launch.
  wallet.run('INSERT INTO wetube_pilot_viewer VALUES(?,?,?,?)',op,player,user,Date.now());
  wallet.run('INSERT INTO wetube_viewer_sessions VALUES(?,?,?,?,?)',op,player,session,Date.now(),'active');
  assert.equal((await cb('balance')).data.balance_minor,'100');
  assert.equal((await cb('debit','tooMuch','110')).data.reason,'INSUFFICIENT_FUNDS');
  assert.equal((await cb('debit')).data.balance_minor,'75');
  assert.equal((await cb('debit')).data.balance_minor,'75');
  assert.equal((await set('reward',0)).code,409);
  assert.equal((await set('reward',1)).code,200);
  assert.equal((await cb('balance')).data.balance_minor,'20');
  assert.equal((await cb('debit','rewardLow','25')).data.reason,'INSUFFICIENT_FUNDS');
  assert.equal((await cb('reversal','r1','25',{original_transaction_id:'r1-debit'})).code,200);
  assert.deepEqual(await balances(),{purchased_balance:100,reward_balance:20});
  assert.equal((await cb('debit','rewardBet','15')).data.balance_minor,'5');
  assert.equal((await set('purchased',2)).code,200);
  assert.equal((await cb('credit','rewardBet','30')).data.balance_minor,'130');
  assert.deepEqual(await balances(),{purchased_balance:130,reward_balance:5});
  assert.equal((await cb('debit','purchaseBet','25')).code,200);
  const payout=await cb('credit','purchaseBet','50');
  assert.equal(payout.code,200);
  assert.deepEqual((await cb('credit','purchaseBet','50')).data,payout.data);
  assert.deepEqual((await cb('status','purchaseBet','0',{transaction_id:'purchaseBet-credit'})).data,payout.data);
  assert.equal((await cb('reversal','purchaseBet','25',{original_transaction_id:'purchaseBet-debit'})).code,409);
  assert.deepEqual(await balances(),{purchased_balance:155,reward_balance:5});
  assert.equal((await cb('debit','loss','5')).code,200);
  assert.equal((await cb('credit','loss','0')).data.status,'applied');
  // A second verified viewer has a distinct account on the same operator and currency.
  const secondUser=randomUUID(),login=randomUUID(),otherSession='ss_second';
  const binding=await post('/operator/bind-viewer',{viewer_id:secondUser,login_id:login,authenticated_at:Math.floor(Date.now()/1000)},
    {authorization:'Bearer '+env.WETUBE_ADAPTER_TOKEN});
  assert.equal(binding.code,200);
  const secondPlayer=binding.data.player_ref;
  assert.notEqual(secondPlayer,player);
  await query('INSERT INTO commerce.user_coins VALUES($1,0,40)',[secondUser]);
  wallet.run('INSERT INTO wetube_viewer_sessions VALUES(?,?,?,?,?)',op,secondPlayer,otherSession,Date.now(),'active');
  const owner={player_ref:secondPlayer,session_id:otherSession};
  const firstBalance=await balances();
  assert.equal((await cb('balance','two','0',owner)).data.balance_minor,'40');
  assert.equal((await cb('debit','two','10',owner)).data.balance_minor,'30');
  const win=await cb('credit','two','15',owner);
  assert.equal(win.data.balance_minor,'45');
  assert.deepEqual((await cb('credit','two','15',owner)).data,win.data);
  assert.deepEqual(await balances(),firstBalance);
  const entries=await new WeTubeCoins(pool).entries(op);
  assert.ok(entries.every(row=>row.ledger_valid));
  assert.equal(entries.find(row=>row.transaction_id==='purchaseBet-credit').movement_source,'purchased');
  assert.equal(entries.find(row=>row.transaction_id==='rewardBet-credit').movement_source,'purchased');
  assert.equal(entries.find(row=>row.transaction_id==='r1-reversal').movement_source,'purchased');
  const config=await post('/integration/workspace/read',{view:'currencies',filters:{}},adminHeaders(auditor));
  assert.equal(config.code,200);assert.equal(config.data.tables[0].rows[0].coin_source,'purchased');
  // Pre-upgrade selections retain the native unit when reloaded or updated by an older client.
  const restored=createCoinPolicy(wallet,op,'VCOIN',0);
  assert.equal(restored.current().currency_mode,'existing');
  assert.ok(restored.history().every(row=>row.currency_mode==='existing'));
  assert.equal((await legacyChange(restored.current().revision)).code,200);
});
