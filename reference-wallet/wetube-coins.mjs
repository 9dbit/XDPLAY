import { randomUUID } from 'node:crypto';
import { WalletFault } from './wallet.mjs';

const fail = (status, code) => { throw new WalletFault(status, code); };
const sources = new Set(['purchased', 'reward']);
const kinds = { debit: 'game_reserve', credit: 'game_settlement', reversal: 'game_reversal' };
const identifier = value => typeof value === 'string' && value.length > 0 && value.length <= 200 && !/[\u0000-\u001f]/u.test(value);
const receiptColumns = 'transaction_id, round_id, session_id, game_id, player_ref, user_id, action, amount, original_transaction_id, reserve_source, result';

export function createCoinPolicy(wallet, operator, currency, scale) {
  wallet.db.exec(`CREATE TABLE IF NOT EXISTS wetube_coin_policy (
    operator TEXT NOT NULL, currency TEXT NOT NULL, revision INTEGER NOT NULL,
    coin_source TEXT NOT NULL CHECK(coin_source IN ('purchased','reward')),
    actor TEXT NOT NULL, at INTEGER NOT NULL, reason TEXT NOT NULL,
    PRIMARY KEY(operator,currency,revision))`);
  // A persisted source always binds the operator to the existing WeTube wallet,
  // including selections made before the mode was exposed in the dashboard.
  const fields = "revision,coin_source,'existing' AS currency_mode";
  const history = () => wallet.all('SELECT '+fields+',actor,at,reason FROM wetube_coin_policy WHERE operator=? AND currency=? ORDER BY revision DESC', operator, currency);
  const current = () => wallet.get('SELECT '+fields+' FROM wetube_coin_policy WHERE operator=? AND currency=? ORDER BY revision DESC LIMIT 1', operator, currency) ?? {revision:0,coin_source:null,currency_mode:null};
  function save(actor, input, reason) {
    if (!sources.has(input.coin_source) || !Number.isSafeInteger(input.revision) || input.revision < 0) fail(422,'INVALID_GAME_COIN_SOURCE');
    const previous = current();
    if (previous.revision !== input.revision) fail(409,'STALE_REVISION');
    const mode = input.currency_mode === undefined ? previous.currency_mode : input.currency_mode;
    if (mode !== 'existing') fail(422,'EXISTING_COIN_CURRENCY_REQUIRED');
    if (currency !== 'VCOIN' || scale !== 0) fail(422,'UNSUPPORTED_NATIVE_COIN_UNIT');
    wallet.run('INSERT INTO wetube_coin_policy VALUES(?,?,?,?,?,?,?)',operator,currency,input.revision+1,input.coin_source,actor,wallet.clock(),reason);
    return {status:'recorded',revision:input.revision+1};
  }
  return {current, history, save};
}

// The pool connects to the operator's staging commerce DB. Its credentials stay on the wallet service.
export class WeTubeCoins {
  constructor(pool) { this.pool = pool; }

  async perform(action, p, user, source, canReserve=true) {
    if (!sources.has(source)) fail(409,'GAME_COIN_SOURCE_REQUIRED');
    if (p.currency !== 'VCOIN' || p.scale !== 0) fail(422,'CURRENCY_MISMATCH');
    if (!user) fail(403,'PILOT_VIEWER_REQUIRED');
    const common = {currency:p.currency,scale:p.scale};
    if (action === 'balance') {
      const {rows:[b]} = await this.pool.query('SELECT reward_balance, purchased_balance FROM commerce.user_coins WHERE user_id=$1',[user]);
      return {...common,balance_minor:String(b?.[source+'_balance'] ?? 0)};
    }
    if (!identifier(p.transaction_id)) fail(422,'INVALID_TRANSACTION');
    const lookup = [p.operator_id,p.transaction_id];
    const get = 'SELECT '+receiptColumns+' FROM commerce.game_coin_receipts WHERE operator_id=$1 AND transaction_id=$2';
    if (action === 'status') {
      const {rows:[old]} = await this.pool.query(get,lookup);
      if (old && (old.user_id!==user || old.player_ref!==p.player_ref)) fail(404,'TRANSACTION_NOT_FOUND');
      return old?.result ?? {...common,transaction_id:p.transaction_id,status:'not_found'};
    }
    if (!Object.hasOwn(kinds,action) || ![p.game_id,p.round_id,p.session_id,p.player_ref].every(identifier)) fail(422,'INVALID_GAME_TRANSACTION');
    if (typeof p.amount_minor!=='string' || !/^(0|[1-9][0-9]{0,9})$/.test(p.amount_minor) ||
        Number(p.amount_minor)>2147483647 || (action==='debit' && p.amount_minor==='0')) fail(422,'INVALID_AMOUNT');
    const amount=Number(p.amount_minor), original=p.original_transaction_id??null;
    if ((action==='reversal' && !identifier(original)) || (action==='debit' && original!==null)) fail(422,'INVALID_ORIGINAL_TRANSACTION');
    const db=await this.pool.connect();
    try {
      await db.query('BEGIN');
      // Serialize a round even when two signed requests claim different players.
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify([p.operator_id,p.round_id])]);
      const {rows:[old]}=await db.query(get,lookup);
      if (old) {
        if (old.action!==action || old.user_id!==user || old.player_ref!==p.player_ref || old.round_id!==p.round_id ||
            old.session_id!==p.session_id || old.game_id!==p.game_id || old.amount!==amount ||
            old.original_transaction_id!==original) fail(409,'IDEMPOTENCY_CONFLICT');
        await db.query('COMMIT');
        return old.result;
      }
      if (action==='debit' && !canReserve) fail(403,'PILOT_SESSION_REQUIRED');
      const {rows:round}=await db.query('SELECT '+receiptColumns+' FROM commerce.game_coin_receipts WHERE operator_id=$1 AND round_id=$2',[p.operator_id,p.round_id]);
      if (round.some(r=>r.action===action)) fail(409,'ROUND_TRANSACTION_EXISTS');
      let reserve=source;
      if (action!=='debit') {
        const debit=round.find(r=>r.action==='debit' && r.result.status==='applied');
        if (!debit) fail(409,'DEBIT_NOT_FOUND');
        if (debit.user_id!==user || debit.player_ref!==p.player_ref || debit.session_id!==p.session_id || debit.game_id!==p.game_id) fail(409,'DEBIT_CONTEXT_MISMATCH');
        if (original!==null && original!==debit.transaction_id) fail(409,'ORIGINAL_TRANSACTION_MISMATCH');
        if (action==='reversal' && amount!==debit.amount) fail(409,'REVERSAL_MISMATCH');
        if (round.some(r=>r.action!=='debit' && r.result.status==='applied')) fail(409,'ROUND_ALREADY_CLOSED');
        reserve=debit.reserve_source;
      }
      const movement=action==='credit'?'purchased':reserve;
      // Coin purchases, episode unlocks and game rounds lock the same physical wallet row.
      await db.query('INSERT INTO commerce.user_coins(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING',[user]);
      const {rows:[balances]}=await db.query('SELECT purchased_balance,reward_balance FROM commerce.user_coins WHERE user_id=$1 FOR UPDATE',[user]);
      const insufficient=action==='debit' && balances[reserve+'_balance']<amount;
      let ledgerId=null;
      if (!insufficient) {
        const delta=action==='debit'?-amount:amount;
        const reward=movement==='reward'?delta:0, purchased=movement==='purchased'?delta:0;
        if (balances.reward_balance+balances.purchased_balance+delta>2147483647) fail(422,'BALANCE_LIMIT');
        await db.query('UPDATE commerce.user_coins SET reward_balance=reward_balance+$2,purchased_balance=purchased_balance+$3 WHERE user_id=$1',[user,reward,purchased]);
        balances.reward_balance+=reward;
        balances.purchased_balance+=purchased;
        ledgerId=randomUUID();
        await db.query(`INSERT INTO commerce.coin_ledger(id,user_id,type,reward_delta,purchased_delta,reference_id,dedup_key)
          VALUES($1,$2,$3,$4,$5,$1,$6)`,[ledgerId,user,kinds[action],reward,purchased,'xdplay:'+JSON.stringify(lookup)]);
      }
      const result={...common,transaction_id:p.transaction_id,status:insufficient?'rejected':'applied',amount_minor:p.amount_minor,
        balance_minor:String(balances[source+'_balance']),...(insufficient?{reason:'INSUFFICIENT_FUNDS'}:{})};
      await db.query(`INSERT INTO commerce.game_coin_receipts(operator_id,transaction_id,round_id,session_id,game_id,player_ref,user_id,
        action,reserve_source,movement_source,original_transaction_id,amount,result,ledger_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [...lookup,p.round_id,p.session_id,p.game_id,p.player_ref,user,action,reserve,movement,original,amount,JSON.stringify(result),ledgerId]);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK');
      if (error.code==='23505') fail(409,'IDEMPOTENCY_CONFLICT');
      throw error;
    } finally {db.release();}
  }

  async entries(operator) {
    const {rows}=await this.pool.query(`SELECT r.transaction_id,r.round_id,r.session_id,r.game_id,r.player_ref,r.action,
      r.reserve_source,r.movement_source,r.original_transaction_id,r.result->>'status' AS status,
      r.amount::text AS amount_minor,r.result->>'balance_minor' AS balance_minor,r.result->>'currency' AS currency,
      (r.result->>'scale')::integer AS scale,(extract(epoch from r.created_at)*1000)::bigint AS created_at,
      CASE WHEN r.result->>'status'='rejected' THEN r.ledger_id IS NULL ELSE
        l.id IS NOT NULL AND l.user_id=r.user_id AND l.type=CASE r.action WHEN 'debit' THEN 'game_reserve' WHEN 'credit' THEN 'game_settlement' ELSE 'game_reversal' END
        AND l.reward_delta=CASE WHEN r.movement_source='reward' THEN CASE WHEN r.action='debit' THEN -r.amount ELSE r.amount END ELSE 0 END
        AND l.purchased_delta=CASE WHEN r.movement_source='purchased' THEN CASE WHEN r.action='debit' THEN -r.amount ELSE r.amount END ELSE 0 END END AS ledger_valid
      FROM commerce.game_coin_receipts r LEFT JOIN commerce.coin_ledger l ON l.id=r.ledger_id
      WHERE r.operator_id=$1 ORDER BY r.created_at,r.transaction_id LIMIT 20001`,[operator]);
    if(rows.length>20000) fail(422,'WALLET_INVENTORY_TOO_LARGE');
    return rows.map(row=>({...row,created_at:Number(row.created_at)}));
  }
}
