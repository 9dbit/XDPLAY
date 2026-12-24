import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {Core} from '../lib/core.mjs';
import {random,sha} from '../lib/security.mjs';
import {signEvidence,verifyEvidence,canonicalEvidence} from '../sdk/evidence-signature.mjs';
import {resolveSourceProvenance} from '../scripts/beta01-qualification.mjs';
const game='uno-luck',OP='op_v2test_alpha',PURPOSE='XDPLAY_SYNTHETIC_OPERATOR_V1';
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'xdplay-v2-evidence-'));
 let now=Date.UTC(2026,10,30,0);
 const env={NODE_ENV:'test',CORE_ENVIRONMENT:'sandbox',CORE_V2_IDENTITY_TEST_ONLY:'true',CORE_V2_EVIDENCE_TEST_ONLY:'true',PANEL_SESSION_SECRET:random(40),CORE_DB_PATH:join(dir,'core.sqlite'),UNO_PROVIDER_ORIGIN:'http://127.0.0.1:18001'};
 let core=new Core({env,clock:()=>now});
 t.after(()=>{core.close();rmSync(dir,{recursive:true,force:true});});
 const f={get c(){return core;},get e(){return core.evidenceRehearsal;},get now(){return now;},advance(ms){now+=ms;},restart(){core.close();core=new Core({env,clock:()=>now});}};
 core.createOperator({name:'Synthetic Alpha',games:[game],currency:'VCOIN',scale:0,protocol_version:2,initial_minor:'10000'},'test',{internal:true,id:OP});
 core.identityRehearsal.saveDisplay(OP,{expected_version:0,transaction:{code:'VCOIN',scale:0},display:{code:'VCOIN',scale:0,rate:{numerator:'1',denominator:'1'},symbol:'TC'},locale:'en-US',rounding:'HALF_UP'});
 f.operatorKeys=generateKeyPairSync('ed25519');f.reportKeys=generateKeyPairSync('ed25519');
 f.key=f.e.registerKey(OP,'operator',f.operatorKeys.publicKey);f.reportKey=f.e.registerKey(OP,'provider_report',f.reportKeys.publicKey);
 return f;
}
const policy=(f,extra={})=>f.e.savePolicy(OP,{game_scope:'*',expected_version:0,effective_at:f.now,model:'gross_usage',fee_bps:2000,fixed_minor:'0',rate_n:'100',rate_d:'1',rounding:'HALF_UP',...extra});
function session(f){
 const l=f.c.createLaunch(f.c.operator(OP),{game_id:game,player_ref:'TEST-P000001'},random(20));
 const token=new URLSearchParams(new URL(l.launch_url).hash.slice(1)).get('xdplay_launch');
 f.c.redeem({game},{token,request_id:'redeem-'+sha(token)});
 return l;
}
const access=s=>({kind:'access',reference:s.session_id,session_id:s.session_id,currency:'VCOIN',scale:0,gross_minor:'0',returns_minor:'0',state:'completed'});
function statement(f,start,rows,extra={}){
 const payload={version:1,environment:'sandbox',deployment_id:f.c.deploymentIdentity.deployment_id,operator_id:OP,game_id:game,key_id:f.key,nonce:randomUUID(),issued_at:f.now,period_start:start,period_end:f.now,complete:true,synthetic_only:true,rows,...extra};
 return {payload,signature:signEvidence(PURPOSE,payload,f.operatorKeys.privateKey)};
}
test('protected evidence flag is fail closed in deployed or non-test contexts',()=>{
 for(const env of [{NODE_ENV:'production',CORE_ENVIRONMENT:'sandbox'},{NODE_ENV:'test',CORE_ENVIRONMENT:'preproduction'},{NODE_ENV:'test',CORE_ENVIRONMENT:'sandbox',RAILWAY_PROJECT_ID:'x'}])
  assert.throws(()=>new Core({env:{...env,CORE_V2_IDENTITY_TEST_ONLY:'true',CORE_V2_EVIDENCE_TEST_ONLY:'true'}}),/restricted/);
 assert.throws(()=>new Core({env:{NODE_ENV:'test',CORE_ENVIRONMENT:'sandbox',CORE_V2_EVIDENCE_TEST_ONLY:'true'}}),/explicit local sandbox/);
});
test('signed operator statement matches local access and round journals, immutable policy, replay, dispute and signed export',async t=>{
 const f=fixture(t),start=f.now;
 const p=policy(f),s=session(f);
 f.advance(10);
 const r=await f.c.reserve({game},{session_id:s.session_id,tenant_id:OP,round_ref:'test-round-1',stake:'1000',max_payout:'1000'});
 await f.c.settle({game},{tenant_id:OP,round_id:r.id,payout:'200',evidence:'synthetic-fixture'});
 f.advance(10);
 policy(f,{expected_version:1,fee_bps:3000});
 const row={kind:'round',reference:r.id,session_id:s.session_id,currency:'VCOIN',scale:0,gross_minor:'1000',returns_minor:'200',state:'completed'};
 const packet=statement(f,start,[access(s),row]);
 const result=f.e.ingest(packet);
 assert.equal(result.replayed,false);assert.equal(f.e.ingest(packet).replayed,true);
 const balanceBefore=f.c.get('SELECT balance_minor FROM players WHERE operator_id=?',OP).balance_minor;
 const a=f.e.reconcile(OP,result.statement_id);
 assert.equal(a.status,'matched');assert.equal(a.matched_count,2);assert.equal(a.simulation_candidate_count,1);assert.equal(a.simulated_fee_by_policy[0].fee_minor,'20000');assert.equal(a.simulated_fee_by_policy[0].policy_id,p.id);assert.equal(a.commercial_invoice_eligible,false);
 const b=f.e.reconcile(OP,result.statement_id);
 assert.deepEqual(a.results,b.results);
 assert.equal(f.c.get('SELECT COUNT(*) n FROM v2_test_usage_journal').n,2);
 assert.equal(f.c.get('SELECT balance_minor FROM players WHERE operator_id=?',OP).balance_minor,balanceBefore);
 const d=f.e.dispute(OP,result.statement_id,{event:'opened',reason_code:'AMOUNT',actor:'test_auditor'});
 assert.equal(f.e.reconcile(OP,result.statement_id).status,'disputed');
 assert.throws(()=>f.e.dispute(OP,result.statement_id,{dispute_id:d.dispute_id,event:'resolved',reason_code:'AMOUNT',actor:'test_auditor'}));
 f.e.dispute(OP,result.statement_id,{dispute_id:d.dispute_id,event:'resolved',reason_code:'AMOUNT',actor:'test_approver'});
 const reports=f.e.runDue(OP);assert.equal(reports.length,1);assert.equal(f.e.runDue(OP).length,0);
 const exported=f.e.signedReport(OP,reports[0].id,f.reportKey,f.reportKeys.privateKey);
 assert.equal(verifyEvidence('XDPLAY_SYNTHETIC_REPORT_V1',exported.payload,exported.signature,f.reportKeys.publicKey),true);
 assert.equal(verifyEvidence('XDPLAY_SYNTHETIC_REPORT_V1',{...exported.payload,commercial_invoice_eligible:true},exported.signature,f.reportKeys.publicKey),false);
 // Export only the synthetic test artifact; no private key, token, or wallet.
 if(process.env.XDPLAY_QA_EXPORT==='1'){
  const out='qa-artifacts/xdplay-evidence';
  mkdirSync(out,{recursive:true});
  const proof={...resolveSourceProvenance(),notice:'Local synthetic QA only; keys are ephemeral test keys, not operator production credentials or a chain of trust.',operator_public_key:f.operatorKeys.publicKey.export({format:'pem',type:'spki'}),report_public_key:f.reportKeys.publicKey.export({format:'pem',type:'spki'}),statement:packet,signed_report:exported};
  writeFileSync(join(out,'signed-evidence-rehearsal.json'),JSON.stringify(proof,null,2)+'\n',{mode:0o600});
 }
 assert.throws(()=>f.c.run('UPDATE v2_test_usage_journal SET record_json=?','{}'),/immutable/);
 f.restart();assert.equal(f.e.runDue(OP).length,0);assert.equal(f.e.ingest(packet).replayed,true);
 assert.equal(f.e.reconcile(OP,result.statement_id).simulated_fee_by_policy[0].fee_minor,'20000');
 assert.equal(f.c.get('PRAGMA integrity_check').integrity_check,'ok');
 assert.equal(f.c.all('PRAGMA foreign_key_check').length,0);
});
test('statement signatures, trust role, deployment, nonce, interval, tamper and revocation checks',t=>{
 const f=fixture(t),start=f.now;policy(f,{model:'fixed_usage',fixed_minor:'500'});const s=session(f);f.advance(10);
 const good=statement(f,start,[access(s)]);
 assert.throws(()=>f.e.ingest({...good,payload:{...good.payload,rows:[]}}),e=>e.code==='INVALID_STATEMENT_SIGNATURE');
 assert.throws(()=>f.e.ingest(statement(f,start,[access(s)],{deployment_id:'wrong-deployment'})),e=>e.code==='INVALID_TEST_STATEMENT');
 assert.throws(()=>f.e.ingest(statement(f,start,[access(s)],{complete:false})),e=>e.code==='INVALID_TEST_STATEMENT');
 assert.throws(()=>f.e.ingest(statement(f,start,[access(s)],{key_id:f.reportKey})),e=>e.code==='UNTRUSTED_EVIDENCE_KEY');
 assert.throws(()=>f.e.registerKey(OP,'provider_report',f.operatorKeys.publicKey),e=>e.code==='KEY_SCOPE_CONFLICT');
 const signed=f.e.ingest(good);
 assert.equal(f.e.ingest(good).replayed,true);
 assert.throws(()=>f.e.ingest(statement(f,start,[],{nonce:good.payload.nonce})),e=>e.code==='STATEMENT_NONCE_REPLAY');
 assert.throws(()=>f.e.ingest(statement(f,start,[access(s)])),e=>e.code==='STATEMENT_PERIOD_OVERLAP');
 const check=f.e.reconcile(OP,signed.statement_id);
 assert.equal(check.simulated_fee_by_policy[0].fee_minor,'500');
 f.e.revokeKey(OP,f.key);assert.equal(f.e.ingest(good).replayed,true);
 const nextStart=f.now;f.advance(10);
 assert.throws(()=>f.e.ingest(statement(f,nextStart,[])),e=>e.code==='UNTRUSTED_EVIDENCE_KEY');
 assert.equal(f.e.reconcile(OP,signed.statement_id).status,'matched');
 assert.equal(canonicalEvidence({b:1,a:'x'}),'{"a":"x","b":1}');
});
test('missing, duplicate and mismatched rows block entire statement candidate fees',async t=>{
 const f=fixture(t),start=f.now;policy(f,{model:'net_consumption'});const s=session(f);
 const r=await f.c.reserve({game},{session_id:s.session_id,tenant_id:OP,round_ref:'test-round-2',stake:'1000',max_payout:'1000'});
 f.advance(10);
 const packet=statement(f,start,[access(s),access(s),{kind:'round',reference:r.id,session_id:s.session_id,currency:'VCOIN',scale:0,gross_minor:'1001',returns_minor:'0',state:'completed'}]);
 const report=f.e.reconcile(OP,f.e.ingest(packet).statement_id);
 assert.equal(report.status,'attention');assert.equal(report.simulation_candidate_count,0);assert.deepEqual(report.simulated_fee_by_policy,[]);
 for(const code of ['DUPLICATE_OPERATOR','AMOUNT_MISMATCH','STATE_MISMATCH','PENDING_EVIDENCE'])assert.ok(report.issues.some(x=>x.code===code),code);
 assert.equal(f.c.get('SELECT COUNT(*) n FROM v2_test_usage_journal').n,0);
});

test('operator isolation and game policy versions stay pinned for synthetic access evidence',t=>{
 const f=fixture(t),start=f.now;
 const global=policy(f,{model:'fixed_usage',fixed_minor:'500'});
 const gamePolicy=policy(f,{game_scope:game,model:'fixed_usage',fixed_minor:'750'});
 const one=session(f);
 assert.equal(one.billing_policy_id,gamePolicy.id);
 f.advance(1);
 const next=policy(f,{game_scope:game,expected_version:1,model:'fixed_usage',fixed_minor:'900'});
 const two=session(f);
 assert.equal(two.billing_policy_id,next.id);
 f.advance(1);
 const statementId=f.e.ingest(statement(f,start,[access(one),access(two)])).statement_id;
 const a=f.e.reconcile(OP,statementId);
 assert.equal(a.status,'matched');
 assert.equal(a.simulation_candidate_count,2);
 assert.equal(a.simulated_fee_by_policy.find(x=>x.policy_id===gamePolicy.id).fee_minor,'750');
 assert.equal(a.simulated_fee_by_policy.find(x=>x.policy_id===next.id).fee_minor,'900');
 assert.equal(a.simulated_fee_by_policy.some(x=>x.policy_id===global.id),false);
 const other='op_v2test_beta';
 f.c.createOperator({name:'Synthetic Beta',games:[game],currency:'VCOIN',scale:0,protocol_version:2,initial_minor:'0'},'test',{internal:true,id:other});
 assert.throws(()=>f.e.reconcile(other,statementId),e=>e.code==='STATEMENT_NOT_FOUND');
 assert.throws(()=>f.e.registerKey(other,'operator',f.operatorKeys.publicKey),e=>e.code==='KEY_SCOPE_CONFLICT');
 assert.throws(()=>f.e.ingest(statement(f,start,[],{operator_id:other})),e=>e.code==='UNTRUSTED_EVIDENCE_KEY');
 assert.throws(()=>f.e.signedReport(other,a.id,f.reportKey,f.reportKeys.privateKey),e=>e.code==='UNTRUSTED_EVIDENCE_KEY');
 assert.throws(()=>f.e.registerKey(OP,'operator',f.operatorKeys.privateKey),e=>e.code==='PUBLIC_KEY_REQUIRED');
});
test('missing row and stale signed statement do not produce candidate fees',t=>{
 const f=fixture(t),start=f.now;
 policy(f,{model:'fixed_usage',fixed_minor:'500'});session(f);f.advance(1);
 const stale=statement(f,start,[]);
 f.advance(300001);
 assert.throws(()=>f.e.ingest(stale),e=>e.code==='STALE_STATEMENT');
 const packet=statement(f,start,[]);
 const report=f.e.reconcile(OP,f.e.ingest(packet).statement_id);
 assert.equal(report.status,'attention');
 assert.ok(report.issues.some(x=>x.code==='MISSING_OPERATOR_ROW'));
 assert.equal(report.simulation_candidate_count,0);
 assert.equal(f.c.get('SELECT COUNT(*) n FROM v2_test_usage_journal').n,0);
});
