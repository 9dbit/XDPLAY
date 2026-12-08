import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createWalletServer} from '../server.mjs';
import {createGameZone} from '../game-zone.mjs';
import {metrics,sha} from '../game-zone-finance.mjs';

const token=()=>randomBytes(32).toString('hex');
function pilot(t) {
  const root=mkdtempSync(join(tmpdir(),'wetube-reports-'));
  const fin=randomUUID(),review=randomUUID(),sup=randomUUID(),ops=randomUUID(),integrator=randomUUID();
  const op='op_wetube',player='wetube-staging-qa-uno',audience='sandbox_core';
  const from='2026-12-05T12:00:00.000Z',to='2026-12-05T14:00:00.000Z';
  let now=Date.parse(from)-1000;
  const env={WALLET_DB_PATH:join(root,'wallet.sqlite'),WALLET_ENVIRONMENT:'sandbox',WALLET_DEPLOYMENT_ID:'wallet_test',WALLET_CORE_AUDIENCE:audience,WALLET_ADMIN_TOKEN:token(),WALLET_MASTER_KEY:token(),WALLET_TEST_CONTROL_ENABLED:'false',
    WALLET_PILOT_OPERATOR_ID:op,WALLET_PILOT_CALLBACK_SECRET:token(),WALLET_PILOT_CURRENCY:'VCOIN',WALLET_PILOT_SCALE:'0',WALLET_PILOT_PLAYER_REF:player,WALLET_PILOT_OPENING_MINOR:'1000',
    XDPLAY_OPERATOR_ID:op,XDPLAY_AUDIENCE:audience,WETUBE_GAME_ZONE_STAFF:JSON.stringify({[fin]:['finance','approver'],[review]:['approver'],[sup]:['support'],[ops]:['ops'],[integrator]:['integration']})};
  const {wallet}=createWalletServer({env,clock:()=>now});
  t.after(()=>{wallet.close();rmSync(root,{recursive:true,force:true});});
  const game='uno-luck',round='rd_pilot',session='ss_pilot';
  const payload={operator_id:op,player_ref:player,game_id:game,session_id:session,round_id:round,currency:'VCOIN',scale:0};
  function entry(action,amount,patch={}) {
    const p={...payload,...patch};return wallet.perform(wallet.operator(op),action,{...p,amount_minor:amount,transaction_id:p.round_id+':'+action});
  }
  entry('debit','25'); now=Date.parse(from); entry('credit','50');now=Date.parse(to)+1000;
  const line={round_id:round,game_id:game,session_id:session,finished_at:from,reserve_reference:round+':debit',settlement_reference:round+':credit',stake_minor:'25',payout_minor:'50'};
  const page={operator_id:op,core_deployment_id:audience,environment:'sandbox',currency:'VCOIN',scale:0,period:{from,to,time_basis:'round.finished_at',bounds:'[from,to)'},production_enabled:false,commercial_invoice_eligible:false,
    fee_basis:'gross_settled_stake',fee_bps:2000,rounding:'DOWN_PER_GAME',totals:{settled_rounds:1,coin_played_minor:'25',payout_minor:'50',draft_fee_minor:'5'}};
  page.games=[{game_id:game,...page.totals}];page.evidence={version:1,total:1,offset:0,next_offset:null,rounds:[line],digest:sha([1,op,'sandbox',audience,from,to,'VCOIN',0,page.fee_basis,2000,page.rounding,[line]])};
  const api={round:async id=>{if(id!==round)throw Object.assign(Error('ROUND_NOT_FOUND'),{status:404});return {id,game_id:game,session_id:session,operator_id:op,status:'settled',finished_at:Date.parse(from)};},
    invoiceBasis:async()=>page,games:async()=>({games:[{id:game,name:'UNO LUCK',enabled:true}]}),revokeSession:async id=>({session_id:id,status:'revoked'})};
  return {zone:createGameZone(wallet,{current:()=>api},env),wallet,api,op,player,fin,review,sup,ops,integrator,from,to,session,entry,
    clockAt:value=>{now=Date.parse(value);}};
}

test('saldo dan bukti lintas cutoff menghasilkan draf yang memerlukan petugas kedua',async t=>{
  const p=pilot(t),input={from:p.from,to:p.to};
  const a=await p.zone.change(p.fin,'compare',input);
  const b=await p.zone.change(p.fin,'compare',input);
  assert.equal(a.run_id,b.run_id);
  const report=await p.zone.read(p.fin,'win-loss',{run_id:a.run_id});
  assert.equal(report.payable,false);assert.equal(report.status,'matched');
  assert.deepEqual(report.tables[0].rows[0],{settled_rounds:1,stake_minor:'25',payout_minor:'50',player_net:'25',operator_margin:'-25',wins:1,losses:0,pushes:0,win_rate:'100.00%',rtp:'200.00%'});
  assert.equal((await p.zone.read(p.fin,'billing',{run_id:a.run_id})).tables.find(t=>t.title.startsWith('Basis')).rows[0].draft_fee_minor,'5');
  await assert.rejects(p.zone.change(p.fin,'review',{run_id:a.run_id,reason:'Finance QA'}),/REVIEW_BLOCKED/);
  await p.zone.change(p.review,'review',{run_id:a.run_id,reason:'Kedua bukti cocok'});
  assert.equal((await p.zone.read(p.review,'billing',{run_id:a.run_id})).tables.find(t=>t.title==='Telaah draf').rows[0].status,'reviewed_nonpayable');
});

test('rekening dan catatan wallet tanpa ronde Core mempertahankan selisih dan memblokir review',async t=>{
  const p=pilot(t);p.clockAt(p.from);p.entry('debit','9',{round_id:'rd_orphan'});p.clockAt('2026-12-05T15:00:00.000Z');
  const a=await p.zone.change(p.fin,'compare',{from:p.from,to:p.to});assert.equal(a.status,'review_required');
  const x=await p.zone.read(p.fin,'reconciliation',{run_id:a.run_id});
  assert.equal(x.tables.find(t=>t.title==='Selisih terbuka').rows[0].round_id,'rd_orphan');
  await assert.rejects(p.zone.change(p.review,'review',{run_id:a.run_id,reason:'Manual review'}),/REVIEW_BLOCKED/);
  await p.zone.change(p.fin,'annotate',{run_id:a.run_id,reference:'rd_orphan',reason:'Periksa waktu penutupan Core'});
});

test('izin server melindungi konfigurasi, ekspor, dokumen dan URL langsung',async t=>{
  const p=pilot(t);assert.deepEqual(p.zone.access(randomUUID()),{menus:[],actions:[]});
  await assert.rejects(p.zone.read(p.sup,'billing'),/ROLE_REQUIRED/);
  await assert.rejects(p.zone.exported(p.sup,'sessions'),/ROLE_REQUIRED/);
  await assert.rejects(p.zone.change(p.review,'publish',{game_id:'uno-luck',shown:false,reason:'Pemeliharaan'}),/ROLE_REQUIRED/);
  await p.zone.change(p.integrator,'publish',{game_id:'uno-luck',shown:false,reason:'Pemeliharaan'});assert.equal(p.zone.visible('uno-luck'),false);
  const rec={record_key:'QA-01',revision:0,document_url:'https://files.example/invoice',document_sha256:'a'.repeat(64),model:'gross_usage',rate:'2000',reason:'Perjanjian latihan'};
  await p.zone.change(p.fin,'contract',rec);await assert.rejects(p.zone.change(p.fin,'contract',rec),/STALE_REVISION/);
  assert.equal((await p.zone.read(p.fin,'contracts')).tables[1].rows.length,1);
});

test('logout mempertahankan identitas historis dan memulihkan revoke yang tertunda',async t=>{
  const p=pilot(t);await p.zone.beginLaunch(p.player,'uno-luck','action_key','https://example.test/game');await p.zone.track(p.player,p.session,'action_key');p.api.revokeSession=async()=>{throw Object.assign(Error(),{status:503});};
  assert.equal((await p.zone.revokeViewer(p.player)).pending,true);p.api.revokeSession=async()=>({status:'revoked'});
  await p.zone.recoverRevocations();
  assert.equal(p.wallet.get('SELECT revocation FROM wetube_viewer_sessions WHERE session_id=?',p.session).revocation,'revoked');
  assert.deepEqual(metrics([]),{settled_rounds:0,stake_minor:'0',payout_minor:'0',player_net:'0',operator_margin:'0',wins:0,losses:0,pushes:0,win_rate:null,rtp:null});
});

test('logout saat launch dan callback lintas sesi tetap terisolasi',async t=>{
  const p=pilot(t); await p.zone.beginLaunch(p.player,'uno-luck','pending_one','https://example.test/game');
  await p.zone.revokeViewer(p.player);
  assert.equal(await p.zone.track(p.player,'ss_late','pending_one'),false);
  await assert.rejects(p.zone.beginLaunch(p.player,'uno-luck','pending_one','https://example.test/game'),/SESSION_REVOKED/);
  p.entry('debit','10',{round_id:'rd_new'});
  assert.throws(()=>p.entry('credit','5',{round_id:'rd_new',session_id:'ss_other'}),/DEBIT_CONTEXT_MISMATCH/);
  assert.throws(()=>p.entry('reversal','10',{round_id:'rd_new',game_id:'other-game',original_transaction_id:'rd_new:debit'}),/DEBIT_CONTEXT_MISMATCH/);
});

test('login terverifikasi mengikat UUID sekali tanpa merubah saldo atau mengalihkan wallet',async t=>{
  const p=pilot(t), uid=randomUUID(),other=randomUUID();
  const first=await Promise.allSettled([uid,other].map(viewer_id=>p.zone.bindViewer({viewer_id,player_ref:p.player})));
  assert.equal(first.filter(r=>r.status==='fulfilled').length,1);
  const bound=p.wallet.get('SELECT viewer_id FROM wetube_pilot_viewer').viewer_id;
  assert.deepEqual(await p.zone.bindViewer({viewer_id:bound,player_ref:p.player}),{bound:true});
  assert.equal(p.wallet.get('SELECT count(*) AS n FROM wetube_pilot_viewer').n,1);
  assert.equal(p.wallet.get('SELECT balance_minor FROM accounts WHERE operator_id=? AND player_ref=?',p.op,p.player).balance_minor,'1025');
});

test('logout global menutup login yang sudah ada, mempertahankan login baru dan menerima pengulangan', async t => {
  const p = pilot(t);
  const viewer = randomUUID(), oldLogin = randomUUID(), newLogin = randomUUID();
  const now = Math.floor(Date.parse(p.to) / 1000) + 1;
  const bind = (login, timestamp=now-30) => p.zone.bindViewer({ player_ref: p.player, viewer_id: viewer, login_id: login, authenticated_at: timestamp });
  const launch = (login, key) => p.zone.beginLaunch(p.player, 'uno-luck', key, 'https://example.test/game', login);
  assert.deepEqual(await bind(oldLogin), { bound: true, closed: false });
  const secondDevice = randomUUID();
  await bind(secondDevice);
  await launch(secondDevice, 'other-device');
  await p.zone.track(p.player, 'ss_second', 'other-device');
  await p.zone.revokeViewer(p.player, oldLogin);
  assert.deepEqual(await bind(oldLogin), { bound: true, closed: true });
  await assert.rejects(launch(oldLogin, 'old-action'), /SESSION_REVOKED/);
  assert.equal(p.wallet.get('SELECT count(*) AS n FROM wetube_launch_intents WHERE action_key=?','old-action').n, 0);
  assert.equal(p.wallet.get('SELECT revocation FROM wetube_viewer_sessions WHERE session_id=?', 'ss_second').revocation, 'revoked');
  assert.equal((await bind(secondDevice)).closed, true);
  assert.equal((await bind(randomUUID(), now - 20)).closed, true);
  p.clockAt(new Date((now + 5) * 1000).toISOString());
  assert.equal((await bind(newLogin, now+5)).closed, false);
  await launch(newLogin, 'fresh-action');
  assert.equal(await p.zone.track(p.player, 'ss_fresh', 'fresh-action'), true);
  await p.zone.revokeViewer(p.player, oldLogin);
  assert.equal(p.wallet.get('SELECT revocation FROM wetube_viewer_sessions WHERE session_id=?', 'ss_fresh').revocation, 'active');
});

test('13 laporan mengembalikan tabel sandbox berdasarkan peran dan bukti periode yang sama', async t => {
  const p = pilot(t);
  const page = data => ({ data, pagination: { offset: 0, limit: 200 } });
  const session = { id: p.session, operator_id: p.op, game_id: 'uno-luck', currency: 'VCOIN', scale: 0,
    status: 'active', created_at: Date.parse(p.from), expires_at: Date.parse(p.to) };
  Object.assign(p.api, {
    schema: async () => ({ info: { version: '1.1.0' } }),
    reconciliation: async () => ({ operator_id: p.op, status: 'matched', rounds_checked: 1 }),
    sessions: async () => page([session]), session: async () => session,
    transactions: async () => page([{ id: 'jr_pilot', operator_id: p.op, reference: 'rd_pilot:debit', amount_minor: '25' }])
  });
  const run = await p.zone.change(p.fin, 'compare', { from: p.from, to: p.to });
  const views = { overview: p.ops, connection: p.integrator, games: p.integrator, sessions: p.ops, rounds: p.fin,
    transactions: p.fin, usage: p.fin, 'win-loss': p.fin, currencies: p.fin, contracts: p.fin,
    reconciliation: p.fin, billing: p.fin, operations: p.ops };
  for (const [view, actor] of Object.entries(views)) {
    assert.ok(p.zone.access(actor).menus.includes(view), view);
    const report = await p.zone.read(actor, view, { run_id: run.run_id });
    assert.equal(report.payable, false, view);
    assert.equal(report.environment, 'sandbox', view);
    assert.equal(report.operator, p.op, view);
    assert.ok(report.tables.some(table => table.rows.length > 0), view);
    if (view === 'connection') assert.equal(report.tables[0].rows[0].status, 'contract_changed');
  }
});

test('verified players have independent stable references and only their latest login ticket is eligible',async t=>{
 const {zone,wallet,op}=pilot(t);
 const a={viewer_id:randomUUID(),login_id:randomUUID(),authenticated_at:12345};
 const b={viewer_id:randomUUID(),login_id:randomUUID(),authenticated_at:12345};
 const {player_ref:alice}=await zone.bindViewer(a);
 const {player_ref:bob}=await zone.bindViewer(b);
 assert.notEqual(alice,bob);
 assert.equal((await zone.bindViewer(a)).player_ref,alice);
 assert.equal(wallet.get('SELECT balance_minor FROM accounts WHERE operator_id=? AND player_ref=?',op,alice).balance_minor,'0');
 const key=randomUUID();
 await zone.beginLaunch(alice,'uno-luck',key,'https://operator.example',a.login_id);
 await zone.track(alice,'ss_alice',key);
 assert.equal(zone.latestTicket(alice,a.login_id).session_id,'ss_alice');
 assert.equal(zone.latestTicket(alice,b.login_id),null);
 assert.equal(zone.latestTicket(bob,b.login_id),null);
 const next=randomUUID();
 await zone.beginLaunch(alice,'uno-luck',next,'https://operator.example',a.login_id);
 assert.equal(zone.latestTicket(alice,a.login_id),null);
 await zone.track(alice,'ss_second',next);
 assert.equal(zone.latestTicket(alice,a.login_id).session_id,'ss_second');
});
