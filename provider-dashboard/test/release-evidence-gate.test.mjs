import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const script=new URL('../scripts/release-evidence-gate.mjs',import.meta.url).pathname;
function run(value){
 const dir=mkdtempSync(join(tmpdir(),'softtech-gate-'));
 try{
  const path=join(dir,'evidence.json');
  writeFileSync(path,JSON.stringify(value));
  return spawnSync(process.execPath,[script,path],{encoding:'utf8'});
 }finally{rmSync(dir,{recursive:true,force:true});}
}
test('missing evidence fails closed',()=>{const r=run({gates:{}});assert.equal(r.status,1);assert.match(r.stdout,/backup_uno/);});
test('PASS without evidence URL is rejected',()=>{const r=run({gates:{backup_uno:{status:'PASS',verified_at:new Date().toISOString(),reviewer:'auditor'}}});assert.equal(r.status,1);});
test('future evidence is rejected',()=>{const r=run({gates:{backup_uno:{status:'PASS',evidence_url:'https://example.org/evidence',verified_at:'2999-01-01T00:00:00Z',reviewer:'auditor'}}});assert.equal(r.status,1);});
test('invalid JSON shape is rejected',()=>{assert.equal(run({gates:[]}).status,2);});

// A provider publication is bound to exactly the rollout and evidence the staff member reviewed.
test('provider activation requires each current provider check and binds the target', async()=>{
 const {providerActivationTarget}=await import('../lib/provider-activation.mjs');
 const checks={backup_verified:true,environment_isolation:true,engine_volume_recovery:true,mfa_enabled:true,
  legal_approval:true,signed_legal_review:true,wallet_reference_verified:true};
 const input={environment:'production',deployment:'service',rollout:'rollout',revision:'a'.repeat(40),checks,
  legal:{decision_id:'decision',signed_original:{verification_id:'original'}},signers:{id:'signer-request'},
  receipt:{provider_ready:true,owner_review:{provider:{evidence_set_sha256:'b'.repeat(64)}}}};
 const token=providerActivationTarget(input);
 assert.match(token,/^[a-f0-9]{64}$/);
 for(const name of Object.keys(checks))assert.equal(providerActivationTarget({...input,checks:{...checks,[name]:false}}),null);
 assert.equal(providerActivationTarget({...input,environment:'sandbox'}),null);
 assert.equal(providerActivationTarget({...input,receipt:{...input.receipt,provider_ready:false}}),null);
 assert.equal(providerActivationTarget({...input,legal:{decision_id:'decision'}}),null);
 assert.notEqual(providerActivationTarget({...input,rollout:'new rollout'}),token);
 assert.notEqual(providerActivationTarget({...input,signers:{id:'replacement'}}),token);
});
