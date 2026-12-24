import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Core} from '../lib/core.mjs';
import {random,sha} from '../lib/security.mjs';
import {identityTestEnabled} from '../lib/identity-v2-test.mjs';
import {renderSessionAmount} from '../sdk/currency-display.mjs';
const games=['uno-luck','mahjong-wild','skygate-5000'];
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'xdplay-v2-protected-'));
 const env={NODE_ENV:'test',CORE_ENVIRONMENT:'sandbox',CORE_V2_IDENTITY_TEST_ONLY:'true',PANEL_SESSION_SECRET:random(40),CORE_DB_PATH:join(dir,'core.sqlite'),UNO_PROVIDER_ORIGIN:'http://127.0.0.1:18001',MAHJONG_PROVIDER_ORIGIN:'http://127.0.0.1:18002',SKYGATE_PROVIDER_ORIGIN:'http://127.0.0.1:18003'};
 let core=new Core({env});
 t.after(()=>{core.close();rmSync(dir,{recursive:true,force:true});});
 return {env,get core(){return core;},restart(){core.close();core=new Core({env});},op(id){return core.createOperator({name:'Synthetic QA',games,currency:'VCOIN',scale:2,protocol_version:2,initial_minor:'0'},'test',{internal:true,id}).operator;}};
}
const config=(version=0,display={code:'VCOIN',scale:2,rate:{numerator:'1',denominator:'1'},symbol:'TC'})=>({expected_version:version,transaction:{code:'VCOIN',scale:2},display,locale:'en-US',rounding:'HALF_UP'});
const launch=(core,id,game=games[0],key=random(20),ref='TEST-P000001')=>core.createLaunch(core.operator(id),{game_id:game,player_ref:ref},key);
const token=l=>new URLSearchParams(new URL(l.launch_url).hash.slice(1)).get('xdplay_launch');
const redeem=(core,l)=>core.redeem({game:l.game_id},{token:token(l),request_id:'redeem-'+sha(token(l))});
test('activation rejects nonlocal environments before opening any database',()=>{
 for(const env of [{NODE_ENV:'production',CORE_ENVIRONMENT:'sandbox'},{NODE_ENV:'test',CORE_ENVIRONMENT:'production'},{NODE_ENV:'test',CORE_ENVIRONMENT:'preproduction'},{NODE_ENV:'test'},{NODE_ENV:'test',CORE_ENVIRONMENT:'sandbox',RAILWAY_PROJECT_ID:'sample'}])
  assert.throws(()=>new Core({env:{...env,CORE_V2_IDENTITY_TEST_ONLY:'true'}}),/restricted to explicit local sandbox tests/);
 assert.equal(identityTestEnabled({}),false);
});
test('protected local identity links legacy currency keys and pins session display across games and restart',t=>{
 const f=fixture(t),op=f.op('op_v2test_alpha'),c=f.core;
 c.identityRehearsal.saveDisplay(op.id,config());
 const ref='TEST-P000001',old='pl_'+sha(op.id+'\n'+ref+'\nTESTALT').slice(0,40);
 c.run('INSERT INTO players VALUES(?,?,?,?,?,?,?)',old,op.id,ref,'TESTALT',0,'0',1);
 const request='fixed-launch-000001';
 const one=launch(c,op.id,games[0],request);
 const r=redeem(c,one);
 assert.equal(r.xdplay_player_id,one.xdplay_player_id);
 assert.equal(r.player_fingerprint,one.player_fingerprint);
 assert.equal(c.get('SELECT COUNT(*) n FROM v2_test_identity_aliases WHERE identity_id=?',one.xdplay_player_id).n,2);
 const ledgerBefore=c.all('SELECT * FROM ledger');
 c.identityRehearsal.saveDisplay(op.id,config(1,{code:'IDR',scale:0,rate:{numerator:'100',denominator:'1'},symbol:'Rp'}));
 const two=launch(c,op.id,games[1]);
 assert.equal(two.xdplay_player_id,one.xdplay_player_id);
 assert.equal(two.player_fingerprint,one.player_fingerprint);
 assert.equal(two.currency_display.version,2);
 assert.deepEqual(launch(c,op.id,games[0],request),one);
 assert.equal(renderSessionAmount(r,'1000').display_text,'TC 10.00');
 assert.equal(renderSessionAmount(redeem(c,two),'1000').display_text,'Rp 100,000');
 assert.deepEqual(c.all('SELECT * FROM ledger'),ledgerBefore);
 assert.equal(c.get('SELECT currency FROM players WHERE id=?',old).currency,'TESTALT');
 assert.throws(()=>c.run('UPDATE v2_test_currency_versions SET config_json=? WHERE operator_id=?','{}',op.id),/immutable/);
 assert.throws(()=>c.run('DELETE FROM v2_test_identity_aliases WHERE legacy_player_id=?',old),/immutable/);
 f.restart();
 const three=launch(f.core,op.id,games[2]);
 assert.equal(three.xdplay_player_id,one.xdplay_player_id);
 assert.equal(f.core.sessionView(f.core.session(one.session_id,op.id)).currency_display.version,1);
 assert.equal(f.core.get('PRAGMA integrity_check').integrity_check,'ok');
});
test('scope, bad reference rollback and legacy behavior when operator not enrolled',t=>{
 const f=fixture(t),a=f.op('op_v2test_alpha'),b=f.op('op_v2test_beta'),c=f.core;
 c.identityRehearsal.saveDisplay(a.id,config());c.identityRehearsal.saveDisplay(b.id,config());
 const p=launch(c,a.id),q=launch(c,b.id);
 assert.notEqual(p.xdplay_player_id,q.xdplay_player_id);assert.notEqual(p.player_fingerprint,q.player_fingerprint);
 assert.deepEqual(c.identityRehearsal.view(p.session_id,b.id),{});
 const count=c.get('SELECT COUNT(*) n FROM sessions').n;
 assert.throws(()=>launch(c,a.id,games[0],random(20),'real@example.com'),e=>e.code==='V2_SYNTHETIC_PLAYER_REQUIRED');
 assert.equal(c.get('SELECT COUNT(*) n FROM sessions').n,count);
 assert.equal(c.get("SELECT COUNT(*) n FROM players WHERE player_ref='real@example.com'").n,0);
 assert.throws(()=>c.identityRehearsal.saveDisplay(a.id,config()),e=>e.code==='STALE_VERSION');
 const legacy=c.createOperator({name:'Legacy fixture',games,currency:'VCOIN',scale:2,initial_minor:'0'}).operator;
 const old=launch(c,legacy.id);assert.equal(Object.hasOwn(old,'xdplay_player_id'),false);
 assert.throws(()=>c.identityRehearsal.saveDisplay(legacy.id,config()),e=>e.code==='V2_SYNTHETIC_OPERATOR_REQUIRED');
 assert.throws(()=>renderSessionAmount({...p,currency:'USD'},'1000'),/SESSION_CURRENCY_MISMATCH/);
 assert.throws(()=>renderSessionAmount(p,1000),/INVALID_AMOUNT/);
});

test('local access evidence is issued once on successful redemption, not launch or retry',t=>{
 const f=fixture(t),a=f.op('op_v2test_alpha'),c=f.core;
 c.identityRehearsal.saveDisplay(a.id,config());
 const one=launch(c,a.id),count=()=>f.core.get('SELECT COUNT(*) n FROM v2_test_access_evidence').n;
 assert.equal(count(),0);
 assert.throws(()=>redeem(c,{...one,game_id:games[1]}));
 assert.equal(count(),0);
 const first=redeem(c,one),again=redeem(c,one);
 assert.equal(count(),1);
 assert.equal(first.v2_access_evidence.usage_id,again.v2_access_evidence.usage_id);
 assert.equal(first.v2_access_evidence.commercial_invoice_eligible,false);
 assert.equal(first.v2_access_evidence.currency_version,1);
 assert.throws(()=>c.redeem({game:one.game_id},{token:token(one),request_id:'different-redeem'}));
 assert.equal(count(),1);
 f.restart();
 assert.equal(redeem(f.core,one).v2_access_evidence.usage_id,first.v2_access_evidence.usage_id);
 assert.equal(count(),1);
 assert.throws(()=>f.core.run('DELETE FROM v2_test_access_evidence WHERE session_id=?',one.session_id),/immutable/);
 const revoked=launch(f.core,a.id);
 f.core.revoke(a.id,revoked.session_id);
 assert.throws(()=>redeem(f.core,revoked));
 assert.equal(count(),1);
});

test('protected access reconciliation checks only scoped session evidence and persists immutable checks',t=>{
 const f=fixture(t),a=f.op('op_v2test_alpha'),b=f.op('op_v2test_beta'),c=f.core;
 c.identityRehearsal.saveDisplay(a.id,config());c.identityRehearsal.saveDisplay(b.id,config());
 const one=launch(c,a.id);redeem(c,one);
 launch(c,a.id);redeem(c,launch(c,b.id));
 const report=c.identityRehearsal.reconcileAccess(a.id);
 assert.equal(report.status,'matched');assert.equal(report.matched_accesses,1);assert.equal(report.unredeemed_sessions,1);assert.equal(report.checked_sessions,2);assert.equal(report.commercial_invoice_eligible,false);
 assert.equal(c.identityRehearsal.reconcileAccess(b.id).matched_accesses,1);
 // Simulate a historical redeemed session whose access evidence is missing.
 const incomplete=launch(c,a.id);
 c.run("UPDATE sessions SET redeem_request='synthetic-missing-proof' WHERE id=?",incomplete.session_id);
 const mismatch=c.identityRehearsal.reconcileAccess(a.id);
 assert.equal(mismatch.status,'attention');assert.ok(mismatch.issues.some(i=>i.code==='MISSING_ACCESS'));
 f.restart();assert.equal(f.core.get('SELECT COUNT(*) n FROM v2_test_access_checks').n,3);
 assert.throws(()=>f.core.run('DELETE FROM v2_test_access_checks WHERE id=?',report.id),/immutable/);
});
