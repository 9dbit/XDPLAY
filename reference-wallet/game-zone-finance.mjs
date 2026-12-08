import {createHash} from 'node:crypto';
import {reconcile} from './operator-reconcile.mjs';
import {WalletFault} from './wallet.mjs';

export const iso = value => new Date(value).toISOString();
export const fault = (status, code) => { throw new WalletFault(status, code); };
export const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

export function closedPeriod(input, now) {
  const {from, to} = input;
  const valid = x => typeof x === 'string' && Number.isFinite(Date.parse(x)) && iso(x) === x;
  if (!valid(from) || !valid(to) || from >= to || Date.parse(to) > now ||
      Date.parse(to) - Date.parse(from) > 31 * 86400000) fault(422, 'INVALID_CLOSED_PERIOD');
  return {from, to, time_basis: 'round.finished_at'};
}

export function walletEntries(wallet, operator) {
  const items = wallet.all(`SELECT t.id AS transaction_id,t.round_id,t.game_id,t.session_id,t.player_ref,
    t.action,t.status,t.created_at,t.receipt_json,COALESCE(t.original_transaction_id,d.id) AS original_transaction_id,l.kind,l.player_ref AS ledger_owner,l.amount_minor AS delta,l.balance_minor AS ledger_balance
    FROM transactions t LEFT JOIN ledger l ON l.operator_id=t.operator_id AND l.transaction_id=t.id
    LEFT JOIN transactions d ON t.action='reversal' AND d.operator_id=t.operator_id AND d.round_id=t.round_id AND d.action='debit' AND d.status='applied'
    WHERE t.operator_id=? ORDER BY t.created_at,t.id LIMIT 20001`, operator);
  if (items.length > 20000) fault(422, 'WALLET_INVENTORY_TOO_LARGE');
  return items.map(({receipt_json,kind,delta,ledger_balance,ledger_owner,...row}) => {
    const receipt = JSON.parse(receipt_json);
    const applied = row.status === 'applied';
    const negative = row.action === 'debit';
    const valid = receipt.transaction_id === row.transaction_id && receipt.status === row.status &&
      (applied ? ledger_owner === row.player_ref && kind === row.action && delta === String(negative ? -BigInt(receipt.amount_minor) : BigInt(receipt.amount_minor))
        && ledger_balance === receipt.balance_minor : kind === null);
    return {...row,
      amount_minor:receipt.amount_minor,balance_minor:receipt.balance_minor,currency:receipt.currency,scale:receipt.scale,ledger_valid:valid};
  });
}

function percentage(a, b) {
  if (b === 0n) return null;
  const pct = (a * 10000n + b / 2n) / b;
  return String(pct / 100n) + '.' + String(pct % 100n).padStart(2, '0') + '%';
}

export function metrics(lines) {
  let stake=0n, payout=0n, wins=0, losses=0, pushes=0;
  for (const row of lines) {
    const debit = BigInt(row.stake_minor), credit = BigInt(row.payout_minor);
    stake += debit; payout += credit;
    if (credit > debit) wins++;
    else if (credit < debit) losses++;
    else pushes++;
  }
  return {settled_rounds:lines.length,stake_minor:String(stake),payout_minor:String(payout),
    player_net:String(payout-stake),operator_margin:String(stake-payout),wins,losses,pushes,
    win_rate:percentage(BigInt(wins),BigInt(lines.length)),rtp:percentage(payout,stake)};
}

async function roundDetails(client, entries, operator) {
  const ids = [...new Set(entries.map(x=>x.round_id))], rows = new Map();
  for (let start=0; start<ids.length; start+=8) {
    await Promise.all(ids.slice(start,start+8).map(async id => {
      try {
        const r = await client.round(id);
        if (r.id !== id || r.operator_id !== operator) fault(502,'ROUND_SCOPE_MISMATCH');
        rows.set(id,r);
      } catch (e) {
        if (e.status !== 404) throw e;
        rows.set(id,null);
      }
    }));
  }
  return rows;
}

export async function comparePeriod(wallet, client, env, input, nativeEntries = async () => []) {
  const operator = env.XDPLAY_OPERATOR_ID, period = closedPeriod(input,wallet.clock());
  const currency = env.WALLET_PILOT_CURRENCY, scale = Number(env.WALLET_PILOT_SCALE);
  async function snapshot() {
    const local=wallet.transaction(()=>({entries:walletEntries(wallet,operator),balance:wallet.reconcile(operator)}));
    const native=await nativeEntries();
    local.entries.push(...native);
    local.balance.transactions+=native.length;
    local.balance.ledger_entries+=native.filter(e=>e.status==='applied').length;
    if(native.some(e=>!e.ledger_valid)) local.balance.status='mismatch';
    return local;
  }
  const before = await snapshot();
  // Inventaris dimulai dari wallet. Reserve lama tetap ikut jika Core menutup ronde dalam periode ini.
  const candidates = before.entries.filter(x=>x.created_at < Date.parse(period.to));
  const detail = await roundDetails(client,candidates,operator);
  const transactions=[], exceptions=[], exposure=[], voids=[], pending=new Set();
  const groups=Map.groupBy(candidates,r=>r.round_id);
  const allByRound=Map.groupBy(before.entries,r=>r.round_id);
  for (const [id,group] of groups) {
    const r=detail.get(id), all=allByRound.get(id);
    if (!r) { pending.add(id); continue; }
    if (r.status==='intent' || r.status==='reserved') {
      exposure.push({round_id:id,game_id:r.game_id,status:r.status,stake_minor:r.stake_minor});
      if (all.some(x=>x.action!=='debit' && x.status==='applied')) pending.add(id);
      continue;
    }
    if (!Number.isSafeInteger(r.finished_at)) { pending.add(id); continue; }
    const finished=iso(r.finished_at);
    if (finished<period.from || finished>=period.to) continue;
    if (r.status==='voided') {
      const debit=all.find(x=>x.action==='debit'&&x.status==='applied');
      const reverse=all.find(x=>x.action==='reversal'&&x.status==='applied');
      const valid=debit && reverse && reverse.original_transaction_id===debit.transaction_id &&
        reverse.amount_minor===debit.amount_minor && all.every(x=>x.ledger_valid && x.game_id===r.game_id &&
        x.session_id===r.session_id && x.currency===currency && x.scale===scale && x.player_ref===debit.player_ref) &&
        !all.some(x=>x.action==='credit'&&x.status==='applied');
      voids.push({round_id:id,game_id:r.game_id,status:valid?'reversed':'review_required'});
      if (!valid) exceptions.push({round_id:id,reason:'reversal_mismatch'});
    } else if (r.status==='settled') {
      transactions.push(...all);
      for (const entry of all) if (!entry.ledger_valid || !entry.game_id || !entry.session_id)
        exceptions.push({reference:entry.transaction_id,reason:'invalid_wallet_ledger'});
    } else if (r.status!=='rejected' || group.some(x=>x.status==='applied')) pending.add(id);
  }
  const pages=[];
  const source={operator_id:operator,core_deployment_id:env.XDPLAY_AUDIENCE,environment:'sandbox',currency,scale,period,
    coverage:{source:'operator_wallet_inventory',complete:true,unresolved_round_ids:[...pending]},transactions};
  const report=await reconcile({invoiceBasis:async page=>{
    const result=await client.invoiceBasis(page); pages.push(result); return result;
  }},source,operator,env.XDPLAY_AUDIENCE);
  const after=await snapshot();
  if (sha(before)!==sha(after)) fault(409,'WALLET_CHANGED_DURING_READ');
  if (before.balance.status!=='matched') exceptions.push({reason:'wallet_balance_mismatch'});
  report.exceptions.push(...exceptions);
  if (report.exceptions.length) report.status='review_required';
  const lines=pages.flatMap(p=>p.evidence.rounds);
  const byId=new Map(transactions.filter(x=>x.action==='debit').map(x=>[x.round_id,x]));
  const rounds=lines.map(row=>({...row,player_ref:byId.get(row.round_id)?.player_ref??null}));
  return {report,rounds,exposure,voids,source,pages,balance:before.balance,as_of:iso(wallet.clock())};
}
