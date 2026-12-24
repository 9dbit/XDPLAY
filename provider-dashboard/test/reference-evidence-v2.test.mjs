import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {performance} from 'node:perf_hooks';
import {generateKeyPairSync} from 'node:crypto';
import {Core} from '../lib/core.mjs';
import {random,sha,signerV2} from '../lib/security.mjs';
import {startReferenceEvidenceGateway} from '../lib/evidence-v2-http-test.mjs';
import {createWalletServer} from '../../reference-wallet/server.mjs';
import {ReferenceEvidenceSource} from '../../reference-wallet/evidence-v2-test.mjs';
import {verifyEvidence} from '../sdk/evidence-signature.mjs';
import {createEncryptedBackup,restoreEncryptedBackup} from '../scripts/sqlite-backup.mjs';
import {startReferenceReconciliationWorker} from '../lib/evidence-v2-worker-test.mjs';
import {startReferenceOffsiteFixture} from './fixtures/reference-offsite-tls.mjs';
import {resolveSourceProvenance} from '../scripts/beta01-qualification.mjs';

const OP='op_v2test_refalpha',GAME='uno-luck',PLAYER='TEST-P000001';
const DEPLOY='xdplay-local-reference-qa';
async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'xdplay-v2-ref-'));
 let now=Date.now();const clock=()=>now;
 const envW={NODE_ENV:'test',WALLET_V2_REFERENCE_TEST_ONLY:'true',WALLET_ENVIRONMENT:'sandbox',WALLET_DEPLOYMENT_ID:'refwallet-local-qa',WALLET_CORE_AUDIENCE:DEPLOY,WALLET_DB_PATH:join(dir,'operator.sqlite'),WALLET_MASTER_KEY:random(40),WALLET_ADMIN_TOKEN:random(40),WALLET_TEST_CONTROL_ENABLED:'true'};
 let {server,wallet}=createWalletServer({env:envW,clock});
 let core,gateway,source;
 const stopWallet=async()=>{if(!server)return;const current=server;server=null;current.closeAllConnections();await new Promise(r=>current.close(r));};
 t.after(async()=>{await gateway?.close();core?.close();await stopWallet();rmSync(dir,{recursive:true,force:true});});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const origin='http://127.0.0.1:'+server.address().port;
 const env={NODE_ENV:'test',CORE_ENVIRONMENT:'sandbox',CORE_DEPLOYMENT_ID:DEPLOY,CORE_V2_IDENTITY_TEST_ONLY:'true',CORE_V2_EVIDENCE_TEST_ONLY:'true',CORE_V2_REFERENCE_TEST_ONLY:'true',CORE_V2_REFERENCE_WALLET_URL:origin+'/wallet',CORE_ALLOWED_WALLET_ORIGINS:origin,PANEL_SESSION_SECRET:random(40),CORE_DB_PATH:join(dir,'provider.sqlite'),UNO_PROVIDER_ORIGIN:'http://127.0.0.1:18001'};
 core=new Core({env,clock});
 const created=core.createOperator({name:'Synthetic Reference Alpha',games:[GAME],currency:'VCOIN',scale:0,wallet_mode:'seamless',wallet_url:origin+'/wallet',protocol_version:2,initial_minor:'0'},'test',{internal:true,id:OP});
 const credential=core.evidenceRehearsal.issueReferenceCredential(OP,['evidence:write','evidence:read']);
 const admin=async(path,body)=>{const r=await fetch(origin+path,{method:'POST',headers:{authorization:'Bearer '+envW.WALLET_ADMIN_TOKEN,'content-type':'application/json'},body:JSON.stringify(body)});assert.ok(r.ok,'reference admin '+r.status);return r.json();};
 await admin('/admin/operators',{operator_id:OP,secret:created.wallet_signing_secret,currency:'VCOIN',scale:0,protocol_version:2});
 await admin('/admin/accounts',{operator_id:OP,player_ref:PLAYER,amount_minor:'10000'});
 source=new ReferenceEvidenceSource(wallet);
 const keys=generateKeyPairSync('ed25519'),reportKeys=generateKeyPairSync('ed25519');
 core.evidenceRehearsal.registerKey(OP,'operator',keys.publicKey);
 core.evidenceRehearsal.registerKey(OP,'provider_report',reportKeys.publicKey);
 core.identityRehearsal.saveDisplay(OP,{expected_version:0,transaction:{code:'VCOIN',scale:0},display:{code:'VCOIN',scale:0,rate:{numerator:'1',denominator:'1'},symbol:'TC'},locale:'en-US',rounding:'HALF_UP'});
 const policy=core.evidenceRehearsal.savePolicy(OP,{game_scope:'*',expected_version:0,effective_at:now,model:'net_consumption',fee_bps:2000,fixed_minor:'0',rate_n:'100',rate_d:'1',rounding:'HALF_UP'});
 gateway=await startReferenceEvidenceGateway(core);
 const call=async({method='POST',path='/test/v2/evidence/statements',packet,nonce=random(18),secret=credential.secret,keyId=credential.key_id,audience=DEPLOY,version='2',unsigned=false}={})=>{
  const body=packet===undefined?'':JSON.stringify(packet),sig=signerV2(secret,'softtech.v2','sandbox',audience,method,path,body,String(Math.floor(now/1000)),nonce);
  const headers=unsigned?{}:{'x-softtech-key':keyId,'x-softtech-version':version,'x-softtech-environment':'sandbox','x-softtech-audience':audience,'x-softtech-timestamp':sig.timestamp,'x-softtech-nonce':sig.nonce,'x-softtech-signature':sig.signature};
  if(method==='POST')headers['content-type']='application/json';
  const r=await fetch(gateway.origin+path,{method,headers,...(method==='POST'?{body}:{})});
  return {status:r.status,data:await r.json()};
 };
 return {get core(){return core;},get now(){return now;},get wallet(){return wallet;},get source(){return source;},keys,reportKeys,credential,launchCredential:created.credential,policy,call,advance(ms=10){now+=ms;},admin,env,dir,envW,
  async restartCore(){await gateway.close();gateway=null;core.close();core=new Core({env,clock});gateway=await startReferenceEvidenceGateway(core);},
  async recoverBoth({providerArchive,walletArchive,providerPassword,walletPassword}){
   await gateway.close();gateway=null;core.close();core=null;
   const port=Number(new URL(origin).port);await stopWallet();wallet=null;source=null;
   // Delete ONLY these generated test databases after both servers close.
   for(const db of [env.CORE_DB_PATH,envW.WALLET_DB_PATH]){
    for(const suffix of ['', '-wal','-shm'])rmSync(db+suffix,{force:true});
    assert.equal(existsSync(db),false);
   }
   const providerPath=join(dir,'recovery','provider.sqlite'),walletPath=join(dir,'recovery','operator.sqlite');
   await restoreEncryptedBackup({source:providerArchive,destination:providerPath,password:providerPassword});
   await restoreEncryptedBackup({source:walletArchive,destination:walletPath,password:walletPassword});
   env.CORE_DB_PATH=providerPath;envW.WALLET_DB_PATH=walletPath;
   ({server,wallet}=createWalletServer({env:envW,clock}));
   server.listen(port,'127.0.0.1');await once(server,'listening');
   source=new ReferenceEvidenceSource(wallet);
   core=new Core({env,clock});gateway=await startReferenceEvidenceGateway(core);
  }
 };

}
function launch(f){
 const c=f.core,l=c.createLaunch(c.operator(OP),{game_id:GAME,player_ref:PLAYER},random(20));
 const token=new URLSearchParams(new URL(l.launch_url).hash.slice(1)).get('xdplay_launch');
 c.redeem({game:GAME},{token,request_id:'redeem-'+sha(token)});
 f.source.observeAccess({operator_id:OP,session_id:l.session_id,player_ref:PLAYER,game_id:GAME});
 return l;
}
const packet=(f,start)=>f.source.statement({operator_id:OP,game_id:GAME,period_start:start,period_end:f.now,privateKey:f.keys.privateKey,publicKey:f.keys.publicKey});
async function recoveryActivity(f){
 const session=launch(f);f.advance();
 const settled=await f.core.reserve({game:GAME},{tenant_id:OP,session_id:session.session_id,round_ref:'recovery-settled',stake:'1000',max_payout:'1000'});
 f.advance();
 await f.core.settle({game:GAME},{tenant_id:OP,round_id:settled.id,payout:'200',evidence:'synthetic-recovery'});
 f.advance();
 const reversed=await f.core.reserve({game:GAME},{tenant_id:OP,session_id:session.session_id,round_ref:'recovery-reversed',stake:'300',max_payout:'300'});
 f.advance();
 await f.core.voidRound({game:GAME},{tenant_id:OP,round_id:reversed.id});
 f.advance();
 return {settled,reversed};
}
function ledgerSnapshot(f){
 return {
  provider_rounds:f.core.all('SELECT * FROM rounds WHERE operator_id=? ORDER BY id',OP),
  provider_ledger:f.core.all('SELECT * FROM ledger WHERE operator_id=? ORDER BY id',OP),
  provider_receipts:f.core.all('SELECT * FROM wallet_ops WHERE operator_id=? ORDER BY id',OP),
  operator_transactions:f.wallet.all('SELECT * FROM transactions WHERE operator_id=? ORDER BY id',OP),
  operator_ledger:f.wallet.all('SELECT * FROM ledger WHERE operator_id=? ORDER BY seq',OP),
  operator_accounts:f.wallet.all('SELECT * FROM accounts WHERE operator_id=? ORDER BY player_ref',OP)
 };
}
function assertRecoveryActivity(snapshot){
 assert.equal(snapshot.provider_rounds.length,2);
 assert.deepEqual(snapshot.provider_rounds.map(r=>r.status).sort(),['settled','voided']);
 assert.deepEqual(snapshot.provider_ledger.map(r=>r.kind).sort(),['credit','debit','debit','reversal']);
 assert.equal(snapshot.provider_receipts.length,4);
 assert.ok(snapshot.provider_receipts.every(r=>r.status==='ok'));
 assert.deepEqual(snapshot.operator_transactions.map(r=>r.action).sort(),['credit','debit','debit','reversal']);
 assert.deepEqual(snapshot.operator_ledger.map(r=>r.kind).sort(),['credit','debit','debit','reversal','seed']);
 assert.equal(snapshot.operator_accounts[0].balance_minor,'9200');
}
async function assertRecoveryReplay(f,activity,before){
 assert.deepEqual(ledgerSnapshot(f),before);
 assert.equal((await f.core.settle({game:GAME},{tenant_id:OP,round_id:activity.settled.id,payout:'200',evidence:'synthetic-recovery'})).status,'settled');
 assert.equal((await f.core.voidRound({game:GAME},{tenant_id:OP,round_id:activity.reversed.id})).status,'voided');
 assert.deepEqual(ledgerSnapshot(f),before,'retries must not append a second debit, credit or reversal');
}
test('reference gate rejects hosted or nonloopback integration before DB open',()=>{
 const base={NODE_ENV:'test',CORE_ENVIRONMENT:'sandbox',CORE_V2_IDENTITY_TEST_ONLY:'true',CORE_V2_EVIDENCE_TEST_ONLY:'true',CORE_V2_REFERENCE_TEST_ONLY:'true',CORE_ALLOWED_WALLET_ORIGINS:'http://127.0.0.1:12345'};
 for(const extra of [{CORE_V2_REFERENCE_WALLET_URL:'https://example.org/wallet'},{CORE_V2_REFERENCE_WALLET_URL:'http://127.0.0.1:12345/other'},{CORE_V2_REFERENCE_WALLET_URL:'http://127.0.0.1:12345/wallet',RAILWAY_PROJECT_ID:'x'},{CORE_V2_REFERENCE_WALLET_URL:'http://127.0.0.1:12345/wallet',NODE_ENV:'production'}])
  assert.throws(()=>new Core({env:{...base,...extra}}),/local sandbox|loopback reference/);
});
test('independent reference wallet, authenticated evidence HTTP and ledger reconciliation survive restart',async t=>{
 const f=await fixture(t),start=f.now,s=launch(f);
 f.advance();
 const r=await f.core.reserve({game:GAME},{tenant_id:OP,session_id:s.session_id,round_ref:'test-ref-round-one',stake:'1000',max_payout:'1000'});
 f.advance();
 await f.core.settle({game:GAME},{tenant_id:OP,round_id:r.id,payout:'200',evidence:'synthetic-fixture'});
 f.advance();
 const reversed=await f.core.reserve({game:GAME},{tenant_id:OP,session_id:s.session_id,round_ref:'test-ref-round-two',stake:'300',max_payout:'300'});
 f.advance();
 await f.core.voidRound({game:GAME},{tenant_id:OP,round_id:reversed.id});
 f.advance();
 const p=packet(f,start),nonce=random(18);
 assert.notEqual(f.wallet.databasePath,f.core.databasePath);
 assert.equal(p.payload.rows.length,3);
 assert.equal(p.payload.rows.find(x=>x.reference===r.id).returns_minor,'200');
 assert.equal(p.payload.rows.find(x=>x.reference===reversed.id).state,'reversed');
 assert.equal((await f.call({packet:p,unsigned:true})).status,401);
 assert.equal((await f.call({packet:p,audience:'another-deployment'})).status,401);
 assert.equal((await f.call({packet:p,version:'1'})).status,401);
 const other=f.core.createOperator({name:'Another synthetic',games:[GAME],currency:'VCOIN',scale:0,protocol_version:2,initial_minor:'0'},'test',{internal:true,id:'op_v2test_other'}).credential;
 assert.equal((await f.call({packet:p,secret:other.secret,keyId:other.key_id})).status,403);
 const tamper={...p,payload:{...p.payload,rows:[]}};
 assert.equal((await f.call({packet:tamper})).data.error,'INVALID_STATEMENT_SIGNATURE');
 const first=await f.call({packet:p,nonce});assert.equal(first.status,201);
 assert.equal((await f.call({packet:p,nonce})).data.error,'REPLAY_DETECTED');
 assert.equal((await f.call({packet:p})).data.replayed,true);
 const id=first.data.statement_id,path='/test/v2/evidence/statements/'+id+'/latest-check';
 assert.equal((await f.call({method:'GET',path})).status,404);
 const balance=f.wallet.get('SELECT balance_minor FROM accounts WHERE operator_id=? AND player_ref=?',OP,PLAYER).balance_minor;
 assert.equal(balance,'9200');
 const check=f.core.evidenceRehearsal.reconcile(OP,id);
 assert.equal(check.status,'matched');assert.equal(check.matched_count,2);assert.equal(check.simulation_candidate_count,1);assert.equal(check.simulated_fee_by_policy[0].fee_minor,'16000');
 assert.equal(check.commercial_invoice_eligible,false);
 assert.equal(f.wallet.get('SELECT balance_minor FROM accounts WHERE operator_id=? AND player_ref=?',OP,PLAYER).balance_minor,balance);
 assert.equal(f.wallet.reconcile(OP).status,'matched');
 assert.equal(f.core.get('SELECT COUNT(*) n FROM v2_test_usage_journal').n,2);
 const report=await f.call({method:'GET',path});assert.equal(report.status,200);assert.equal(report.data.report.id,check.id);
 const signed=f.core.evidenceRehearsal.signedReport(OP,check.id,f.core.get("SELECT key_id FROM v2_test_evidence_keys WHERE operator_id=? AND role='provider_report'",OP).key_id,f.reportKeys.privateKey);
 assert.ok(verifyEvidence('XDPLAY_SYNTHETIC_REPORT_V1',signed.payload,signed.signature,f.reportKeys.publicKey));
 if(process.env.XDPLAY_QA_EXPORT==='1'){
  const out='qa-artifacts/xdplay-reference';mkdirSync(out,{recursive:true});
  writeFileSync(join(out,'reference-integration-proof.json'),JSON.stringify({...resolveSourceProvenance(),notice:'Isolated nonredeemable synthetic reference wallet; no production trust or commercial invoice eligibility',separate_databases:true,operator_public_key:f.keys.publicKey.export({type:'spki',format:'pem'}),report_public_key:f.reportKeys.publicKey.export({type:'spki',format:'pem'}),statement:p,signed_report:signed,reference_reconciliation:f.wallet.reconcile(OP),reference_balance_minor:balance},null,2)+'\n',{mode:0o600});
 }
 const journal=f.core.get('SELECT * FROM v2_test_usage_journal LIMIT 1');
 assert.throws(()=>f.core.run('INSERT OR REPLACE INTO v2_test_usage_journal VALUES(?,?,?,?,?,?,?,?,?,?)',journal.usage_id,journal.operator_id,journal.game_id,journal.session_id,journal.event_kind,journal.transaction_ref,journal.currency_version,journal.policy_id,'{}',journal.created_at),/immutable/);
 await f.restartCore();
 assert.equal((await f.call({packet:p,nonce})).data.error,'REPLAY_DETECTED');
 assert.equal((await f.call({packet:p})).data.replayed,true);
 assert.equal(f.core.evidenceRehearsal.reconcile(OP,id).simulated_fee_by_policy[0].fee_minor,'16000');
 assert.equal(f.core.get('SELECT COUNT(*) n FROM v2_test_usage_journal').n,2);
 assert.equal(f.core.all('PRAGMA foreign_key_check').length,0);
 const readOnly=f.core.evidenceRehearsal.issueReferenceCredential(OP,['evidence:read']);
 assert.equal((await f.call({packet:p,secret:readOnly.secret,keyId:readOnly.key_id})).data.error,'SCOPE_DENIED');
});
test('pending reference receipt and missing provider acknowledgement block simulated fees',async t=>{
 const f=await fixture(t),start=f.now,s=launch(f);f.advance();
 const r=await f.core.reserve({game:GAME},{tenant_id:OP,session_id:s.session_id,round_ref:'test-ref-pending',stake:'100',max_payout:'100'});
 f.advance();
 const p=packet(f,start);
 assert.equal(p.payload.rows.find(x=>x.reference===r.id).state,'pending');
 const received=await f.call({packet:p});assert.equal(received.status,201);
 f.core.run("UPDATE wallet_ops SET status='unknown' WHERE operator_id=? AND round_id=? AND action='debit'",OP,r.id);
 const check=f.core.evidenceRehearsal.reconcile(OP,received.data.statement_id);
 assert.equal(check.status,'attention');assert.equal(check.simulation_candidate_count,0);
 assert.ok(check.issues.some(x=>x.code==='PENDING_EVIDENCE'));
 assert.ok(check.issues.some(x=>x.code==='PROVIDER_RECEIPT_MISMATCH'));
 assert.equal(check.commercial_invoice_eligible,false);
});

async function until(predicate,timeout=5000){
 const start=performance.now();
 while(!predicate()){if(performance.now()-start>timeout)throw Error('QA_WAIT_TIMEOUT');await delay(20);}
}
test('scoped evidence credentials rotate and revoke without modifying existing launch credential',async t=>{
 const f=await fixture(t),start=f.now;launch(f);f.advance();
 const p=packet(f,start),e=f.core.evidenceRehearsal;
 assert.throws(()=>e.issueReferenceCredential(OP,['sessions:write']),x=>x.code==='INVALID_EVIDENCE_SCOPES');
 assert.throws(()=>e.issueReferenceCredential(OP,['evidence:read'],{replaceKeyId:f.launchCredential.key_id}),x=>x.code==='EVIDENCE_CREDENTIAL_NOT_FOUND');
 assert.throws(()=>e.issueReferenceCredential(OP,['evidence:read'],{replaceKeyId:f.credential.key_id}),x=>x.code==='ROTATION_SCOPE_MISMATCH');
 const next=e.issueReferenceCredential(OP,['evidence:read','evidence:write'],{replaceKeyId:f.credential.key_id});
 assert.equal((await f.call({packet:p})).status,401);
 assert.equal((await f.call({packet:p,keyId:next.key_id,secret:next.secret})).status,201);
 assert.equal(f.core.get('SELECT revoked_at FROM api_keys WHERE id=?',f.launchCredential.key_id).revoked_at,null);
 assert.throws(()=>e.revokeReferenceCredential(OP,f.launchCredential.key_id),x=>x.code==='EVIDENCE_CREDENTIAL_NOT_FOUND');
 e.revokeReferenceCredential(OP,next.key_id);e.revokeReferenceCredential(OP,next.key_id);
 assert.equal((await f.call({packet:p,keyId:next.key_id,secret:next.secret})).status,401);
 assert.ok(!f.core.all('SELECT * FROM audit').some(a=>JSON.stringify(a).includes(next.secret)));
});
test('disabled reference operators cannot submit evidence or issue credentials but retain scoped historical audit access',async t=>{
 const f=await fixture(t),start=f.now;launch(f);f.advance();
 const p=packet(f,start),received=await f.call({packet:p});assert.equal(received.status,201);
 const e=f.core.evidenceRehearsal,check=e.reconcile(OP,received.data.statement_id);
 const path='/test/v2/evidence/statements/'+received.data.statement_id+'/latest-check';
 const readOnly=e.issueReferenceCredential(OP,['evidence:read']);
 const keysBefore=f.core.all('SELECT id,revoked_at FROM api_keys WHERE operator_id=? ORDER BY id',OP);
 // Internal fixture operators cannot be edited through the regular staff API.
 f.core.run("UPDATE operators SET status='disabled' WHERE id=?",OP);
 assert.equal((await f.call({packet:p})).data.error,'OPERATOR_DISABLED');
 assert.throws(()=>e.ingest(p),x=>x.code==='OPERATOR_DISABLED');
 assert.throws(()=>e.issueReferenceCredential(OP,['evidence:read']),x=>x.code==='OPERATOR_DISABLED');
 assert.throws(()=>e.issueReferenceCredential(OP,['evidence:read','evidence:write'],{replaceKeyId:f.credential.key_id}),x=>x.code==='OPERATOR_DISABLED');
 assert.deepEqual(f.core.all('SELECT id,revoked_at FROM api_keys WHERE operator_id=? ORDER BY id',OP),keysBefore);
 const audit=await f.call({method:'GET',path,keyId:readOnly.key_id,secret:readOnly.secret});
 assert.equal(audit.status,200);assert.equal(audit.data.report.id,check.id);
 e.revokeReferenceCredential(OP,readOnly.key_id);
 assert.equal((await f.call({method:'GET',path,keyId:readOnly.key_id,secret:readOnly.secret})).status,401);
 assert.equal(f.core.get('SELECT COUNT(*) n FROM v2_test_signed_statements').n,1);
 f.core.run("UPDATE operators SET status='enabled' WHERE id=?",OP);
 assert.equal((await f.call({packet:p})).data.replayed,true);
});
test('local scheduled worker and independent encrypted backup/restore preserve evidence, replay and both ledgers',async t=>{
 const f=await fixture(t),start=f.now;
 f.core.db.exec('PRAGMA wal_autocheckpoint=0');f.wallet.db.exec('PRAGMA wal_autocheckpoint=0');
 const activity=await recoveryActivity(f),ledgers=ledgerSnapshot(f);assertRecoveryActivity(ledgers);
 const p=packet(f,start),nonce=random(18);
 const received=await f.call({packet:p,nonce});assert.equal(received.status,201);
 const id=received.data.statement_id,path='/test/v2/evidence/statements/'+id+'/latest-check';
 const count=()=>f.core.get('SELECT COUNT(*) n FROM v2_test_schedule_runs').n;
 let worker=startReferenceReconciliationWorker(f.core,{operatorIds:[OP],pollMs:25});
 try{
  await until(()=>count()===1);
  await until(()=>worker.status().polls>=3);
  assert.equal(count(),1);assert.equal(worker.status().failures,0);
  assert.equal((await f.call({method:'GET',path})).data.report.status,'matched');
  f.advance(3600000);
  await until(()=>count()===2);
 }finally{worker.stop();}
 const before=Object.fromEntries(f.core.all("SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE 'v2_test_%' ORDER BY name").map(x=>[x.name,f.core.all('SELECT * FROM '+x.name+' ORDER BY rowid')]));
 const walletBefore=f.wallet.reconcile(OP),identity=f.core.deploymentIdentity;
 const beforeRead=await f.call({method:'GET',path});
 const oldNonce=beforeRead.data.report.id;
 const providerArchive=join(f.dir,'archives','provider.stbk'),walletArchive=join(f.dir,'archives','operator.stbk');
 const providerPassword=random(40),walletPassword=random(40);
 const a=await createEncryptedBackup({source:f.env.CORE_DB_PATH,destination:providerArchive,password:providerPassword});
 const b=await createEncryptedBackup({source:f.envW.WALLET_DB_PATH,destination:walletArchive,password:walletPassword});
 assert.equal(a.format,'STBK02');assert.equal(b.format,'STBK02');
 assert.ok(!readFileSync(providerArchive).includes(Buffer.from('TEST-P000001')));
 assert.ok(!readFileSync(walletArchive).includes(Buffer.from('TEST-P000001')));
 const wrong=join(f.dir,'wrong','provider.sqlite');
 await assert.rejects(restoreEncryptedBackup({source:providerArchive,destination:wrong,password:walletPassword}));
 assert.equal(existsSync(wrong),false);
 const originalProvider=f.env.CORE_DB_PATH,originalWallet=f.envW.WALLET_DB_PATH;
 const recoveryStart=performance.now();
 await f.recoverBoth({providerArchive,walletArchive,providerPassword,walletPassword});
 const recoveryMs=performance.now()-recoveryStart;
 assert.equal(existsSync(originalProvider),false);assert.equal(existsSync(originalWallet),false);
 assert.deepEqual(f.core.deploymentIdentity,identity);
 for(const [name,rows] of Object.entries(before))assert.deepEqual(f.core.all('SELECT * FROM '+name+' ORDER BY rowid'),rows,name);
 assert.deepEqual(f.wallet.reconcile(OP),walletBefore);
 await assertRecoveryReplay(f,activity,ledgers);
 assert.equal((await f.call({method:'GET',path})).data.report.id,oldNonce);
 // Original transport nonce is now outside its freshness window, but the
 // durable record remains. Re-sign with the same nonce and current timestamp.
 assert.equal((await f.call({packet:p,nonce})).data.error,'REPLAY_DETECTED');
 assert.equal((await f.call({packet:p})).data.replayed,true);
 assert.equal(f.core.get('PRAGMA integrity_check').integrity_check,'ok');
 assert.equal(f.wallet.get('PRAGMA integrity_check').integrity_check,'ok');
 assert.equal(f.core.all('PRAGMA foreign_key_check').length,0);
 assert.equal(f.wallet.all('PRAGMA foreign_key_check').length,0);
 worker=startReferenceReconciliationWorker(f.core,{operatorIds:[OP],pollMs:25});
 try{
  await until(()=>worker.status().polls>=3);assert.equal(count(),2);
  f.advance(3600000);await until(()=>count()===3);
  assert.equal(worker.status().failures,0);
 }finally{worker.stop();}
 const proof={scope:'local isolated reference QA; synthetic nonredeemable currency',provider_archive_sha256:a.sha256,wallet_archive_sha256:b.sha256,provider_archive_bytes:a.bytes,wallet_archive_bytes:b.bytes,local_recovery_elapsed_ms:Math.round(recoveryMs),original_test_database_copies_removed:true,protected_tables_restored:Object.keys(before).length,scheduled_checks_before_loss:2,scheduled_checks_after_restore:3,wallet_reconciliation:walletBefore.status,provider_rounds_restored:ledgers.provider_rounds.length,provider_ledger_rows_restored:ledgers.provider_ledger.length,operator_transactions_restored:ledgers.operator_transactions.length,operator_ledger_rows_restored:ledgers.operator_ledger.length,reference_balance_minor:'9200',settlement_and_reversal_retry_idempotent:true,provider_integrity:'ok',wallet_integrity:'ok',replay_preserved:true,wrong_archive_key_rejected:true,production_volume_loss_tested:false,production_rto_measured:false,commercial_invoice_eligible:false};
 t.diagnostic(JSON.stringify(proof));
 if(process.env.XDPLAY_QA_EXPORT==='1'){
  const out='qa-artifacts/xdplay-recovery';mkdirSync(out,{recursive:true});
  writeFileSync(join(out,'recovery-proof.json'),JSON.stringify({...resolveSourceProvenance(),...proof},null,2)+'\n',{mode:0o600});
 }
});

test('TLS object storage recovery uses role-scoped encrypted archives and preserves both independent databases',async t=>{
 const f=await fixture(t),start=f.now;
 const activity=await recoveryActivity(f),ledgers=ledgerSnapshot(f);assertRecoveryActivity(ledgers);
 const p=packet(f,start),nonce=random(18);
 const received=await f.call({packet:p,nonce});assert.equal(received.status,201);
 const id=received.data.statement_id,path='/test/v2/evidence/statements/'+id+'/latest-check';
 const report=f.core.evidenceRehearsal.reconcile(OP,id);assert.equal(report.status,'matched');
 const before=f.wallet.reconcile(OP),identity=f.core.deploymentIdentity;
 const providerPassword=random(40),walletPassword=random(40);
 const providerArchive=join(f.dir,'outgoing','provider.stbk'),walletArchive=join(f.dir,'outgoing','operator.stbk');
 const a=await createEncryptedBackup({source:f.env.CORE_DB_PATH,destination:providerArchive,password:providerPassword});
 const b=await createEncryptedBackup({source:f.envW.WALLET_DB_PATH,destination:walletArchive,password:walletPassword});
 const storage=await startReferenceOffsiteFixture(join(f.dir,'tls-storage-fixture'));
 try{
  const up=await storage.upload('provider',providerArchive),uw=await storage.upload('operator',walletArchive);
  assert.equal(up.sha256,a.sha256);assert.equal(uw.sha256,b.sha256);
  assert.equal(up.bytes,a.bytes);assert.equal(uw.bytes,b.bytes);
  await storage.assertEncrypted('provider',PLAYER);await storage.assertEncrypted('operator',PLAYER);
  const denied=join(f.dir,'denied.stbk');
  await assert.rejects(storage.wrongScope('provider',denied),e=>e.httpStatus===403);
  assert.equal(existsSync(denied),false);
  await assert.rejects(storage.untrustedTLS('provider',join(f.dir,'untrusted.stbk')));
  assert.equal(existsSync(join(f.dir,'untrusted.stbk')),false);
  rmSync(providerArchive);rmSync(walletArchive);
  assert.equal(existsSync(providerArchive),false);assert.equal(existsSync(walletArchive),false);
  const downP=join(f.dir,'download','provider.stbk'),downW=join(f.dir,'download','operator.stbk');
  const rp=await storage.download('provider',downP),rw=await storage.download('operator',downW);
  assert.equal(rp.sha256,up.sha256);assert.equal(rw.sha256,uw.sha256);
  assert.equal(rp.bytes,up.bytes);assert.equal(rw.bytes,uw.bytes);
  const originalProvider=f.env.CORE_DB_PATH,originalWallet=f.envW.WALLET_DB_PATH;
  await f.recoverBoth({providerArchive:downP,walletArchive:downW,providerPassword,walletPassword});
  assert.equal(existsSync(originalProvider),false);assert.equal(existsSync(originalWallet),false);
  assert.deepEqual(f.core.deploymentIdentity,identity);assert.deepEqual(f.wallet.reconcile(OP),before);
  await assertRecoveryReplay(f,activity,ledgers);
  assert.equal((await f.call({method:'GET',path})).data.report.id,report.id);
  assert.equal((await f.call({packet:p,nonce})).data.error,'REPLAY_DETECTED');
  assert.equal((await f.call({packet:p})).data.replayed,true);
  assert.equal(f.core.get('PRAGMA integrity_check').integrity_check,'ok');
  assert.equal(f.wallet.get('PRAGMA integrity_check').integrity_check,'ok');
  assert.equal(f.core.all('PRAGMA foreign_key_check').length,0);
  assert.equal(f.wallet.all('PRAGMA foreign_key_check').length,0);
  const stats=storage.stats();
  assert.equal(stats.puts,2);assert.equal(stats.gets,2);assert.equal(stats.authenticated,4);assert.equal(stats.denied,1);
  const proof={scope:'local synthetic TLS S3 fixture, not an external cloud service',tls_verified:true,untrusted_certificate_rejected:true,cross_role_storage_credential_denied:true,encrypted_archive_checksums_verified:true,local_archive_copies_removed_before_download:true,independent_databases_restored:true,provider_identity_preserved:true,reference_reconciliation:before.status,provider_rounds_restored:ledgers.provider_rounds.length,provider_ledger_rows_restored:ledgers.provider_ledger.length,operator_transactions_restored:ledgers.operator_transactions.length,operator_ledger_rows_restored:ledgers.operator_ledger.length,reference_balance_minor:'9200',settlement_and_reversal_retry_idempotent:true,replay_preserved:true,provider_integrity:'ok',wallet_integrity:'ok',provider_archive_sha256:up.sha256,operator_archive_sha256:uw.sha256,provider_archive_bytes:up.bytes,operator_archive_bytes:uw.bytes,storage_requests:stats,actual_cloudflare_r2_tested:false,railway_volume_loss_tested:false,commercial_invoice_eligible:false};
  t.diagnostic(JSON.stringify(proof));
  if(process.env.XDPLAY_QA_EXPORT==='1'){
   const out='qa-artifacts/xdplay-offsite-tls';mkdirSync(out,{recursive:true});
   writeFileSync(join(out,'tls-object-storage-recovery-proof.json'),JSON.stringify({...resolveSourceProvenance(),...proof},null,2)+'\n',{mode:0o600});
  }
 }finally{await storage.close();}
});
