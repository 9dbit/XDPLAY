import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,symlinkSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {walletProfileDigest,certifiedWalletProfiles,GATE_REQUIREMENTS,attestationBytes,canonicalJSON,verifyEvidenceBundle} from '../evidence-gate.mjs';
function fixture(){const root=mkdtempSync(path.join(os.tmpdir(),'signed-gates-')),now=Date.now(),verified_at=new Date(now-1000).toISOString(),expires_at=new Date(now+3600000).toISOString(),target={environment:'production',deployment_id:'production-deployment-test',source_commits:Object.fromEntries(['core','uno','mahjong','skygate','wallet'].map(k=>[k,'a'.repeat(40)]))},data='TEST FIXTURE ONLY — this is not release evidence\n',material={path:'fixture.txt',sha256:createHash('sha256').update(data).digest('hex'),size_bytes:Buffer.byteLength(data)};writeFileSync(path.join(root,material.path),data);
 const pairs=new Map(),keys=[];const add=(role,person,independent=false)=>{const {publicKey,privateKey}=generateKeyPairSync('ed25519'),key_id='key-'+role;keys.push({key_id,person_id:person,roles:[role],identity_type:'human',independent,verified_at,expires_at,public_key_pem:publicKey.export({format:'pem',type:'spki'})});pairs.set(key_id,privateKey);return key_id;};
 for(const [role,person,independent]of [['engineering_reviewer','engineer',false],['security_reviewer','security-reviewer',true],['operator_certifier','external-operator-reviewer',true],['math_reviewer','math-reviewer',true],['legal_approver','legal-reviewer',true],['release_requester','request-person',false],['release_approver','approval-person',false]])add(role,person,independent);
 const signed=(role,payload)=>{const key_id='key-'+role;return {key_id,payload,signature:sign(null,attestationBytes(payload),pairs.get(key_id)).toString('base64url')};};
 const base={schema_version:1,status:'PASS',target,verified_at,expires_at,materials:[material]},attestations=Object.entries(GATE_REQUIREMENTS).map(([gate,r])=>signed(r.role,{...base,gate,...(gate==='wallet_external_operator'?{classification:'external_operator_conformance',external_operator_id:'external-company-wallet'}:{}),...(['load_500','load_1000','soak'].includes(gate)?{classification:'real_native_session_http_load'}:{})}));
 const evidence_set_sha256=createHash('sha256').update(canonicalJSON(attestations)).digest('hex'),release_approvals={request:signed('release_requester',{...base,gate:'go_live_request',release_id:'release-fixture-01',evidence_set_sha256}),approve:signed('release_approver',{...base,gate:'go_live_approve',release_id:'release-fixture-01',requester_person_id:'request-person',evidence_set_sha256})};
 return {root,now,target,bundle:{schema_version:1,target,attestations,release_approvals},registry:{schema_version:1,keys},signed,cleanup:()=>rmSync(root,{recursive:true,force:true})};}
function verify(f){return verifyEvidenceBundle(f.bundle,{registry:f.registry,evidenceRoot:f.root,expectedTarget:f.target,now:f.now});}
test('complete fixture verifies signatures, digests and distinct verified reviewers',()=>{const f=fixture();try{assert.equal(verify(f).ready,true);}finally{f.cleanup();}});
test('missing human trust registry and missing external certification fail closed',()=>{const f=fixture();try{assert.equal(verifyEvidenceBundle(f.bundle,{registry:{schema_version:1,keys:[]},evidenceRoot:f.root,expectedTarget:f.target}).ready,false);f.bundle.attestations=f.bundle.attestations.filter(x=>x.payload.gate!=='wallet_external_operator');const r=verify(f);assert.equal(r.ready,false);assert.equal(r.gates.wallet_external_operator.status,'BLOCKED');assert.ok(r.approval_errors.some(x=>x.includes('EVIDENCE_SET')));}finally{f.cleanup();}});
test('tampering with payload or artifact is rejected',()=>{const f=fixture();try{f.bundle.attestations[0].payload.status='FAIL';assert.equal(verify(f).gates.backup_uno.status,'BLOCKED');writeFileSync(path.join(f.root,'fixture.txt'),'tampered');assert.equal(verify(f).gates.environment_isolation.status,'BLOCKED');}finally{f.cleanup();}});
test('one person cannot request and approve with different keys',()=>{const f=fixture();try{f.registry.keys.find(k=>k.roles.includes('release_approver')).person_id='request-person';const r=verify(f);assert.equal(r.ready,false);assert.ok(r.approval_errors.includes('REQUESTER_AND_APPROVER_MUST_DIFFER'));}finally{f.cleanup();}});
test('automation or implementer cannot impersonate independent security review',()=>{const f=fixture();try{const k=f.registry.keys.find(k=>k.roles.includes('security_reviewer'));k.identity_type='automation';assert.equal(verify(f).gates.security_review.status,'BLOCKED');k.identity_type='human';k.person_id='engineer';assert.equal(verify(f).gates.security_review.status,'BLOCKED');}finally{f.cleanup();}});
test('other deployment, revoked identity and expired material review are rejected',()=>{const f=fixture();try{f.target={...f.target,deployment_id:'other-production'};assert.equal(verify(f).ready,false);f.target=f.bundle.target;f.registry.keys[0].revoked=true;assert.equal(verify(f).gates.backup_uno.status,'BLOCKED');f.registry.keys[0].revoked=false;const entry=f.bundle.attestations[0];entry.payload.verified_at='2000-01-01T00:00:00Z';f.bundle.attestations[0]=f.signed('engineering_reviewer',entry.payload);assert.equal(verify(f).gates.backup_uno.status,'BLOCKED');}finally{f.cleanup();}});
test('reference-wallet claim cannot satisfy external operator gate',()=>{const f=fixture();try{const i=f.bundle.attestations.findIndex(x=>x.payload.gate==='wallet_external_operator'),p={...f.bundle.attestations[i].payload,classification:'internal_reference_wallet_conformance',external_operator_id:'op_qualification_test'};f.bundle.attestations[i]=f.signed('operator_certifier',p);assert.equal(verify(f).gates.wallet_external_operator.status,'BLOCKED');}finally{f.cleanup();}});
test('material traversal and symlink escape are rejected even if signed',()=>{const f=fixture();const outside=mkdtempSync(path.join(os.tmpdir(),'gate-outside-'));try{writeFileSync(path.join(outside,'fixture.txt'),'TEST FIXTURE ONLY — this is not release evidence\n');symlinkSync(path.join(outside,'fixture.txt'),path.join(f.root,'escape.txt'));const p={...f.bundle.attestations[0].payload,materials:[{...f.bundle.attestations[0].payload.materials[0],path:'escape.txt'}]};f.bundle.attestations[0]=f.signed('engineering_reviewer',p);assert.equal(verify(f).gates.backup_uno.status,'BLOCKED');p.materials[0].path='../outside';f.bundle.attestations[0]=f.signed('engineering_reviewer',p);assert.equal(verify(f).gates.backup_uno.status,'BLOCKED');}finally{f.cleanup();rmSync(outside,{recursive:true,force:true});}});

test('console checks external operator and signed native restore scope against the deployed candidate', async t => {
 const {releaseMaterialsReader}=await import('../../provider-dashboard/lib/release-materials.mjs');
 const f=fixture(), trust=mkdtempSync(path.join(os.tmpdir(),'xdplay-trust-'));
 t.after(()=>{f.cleanup();rmSync(trust,{recursive:true,force:true});});
 const json=(file,x)=>writeFileSync(file,JSON.stringify(x));
 const registryFile=path.join(trust,'reviewers.json'),targetFile=path.join(trust,'target.json');
 json(registryFile,f.registry);json(targetFile,f.target);
 const env={XDPLAY_RELEASE_EVIDENCE_DIR:f.root,XDPLAY_REVIEWER_REGISTRY_FILE:registryFile,
  XDPLAY_RELEASE_TARGET_FILE:targetFile,RAILWAY_GIT_COMMIT_SHA:f.target.source_commits.core,
  XDPLAY_CERTIFICATION_OPERATOR_ID:'external-company-wallet'};
 const core={env,deploymentIdentity:{deployment_id:f.target.deployment_id,environment:'production'}};
 const reader=releaseMaterialsReader(core);
 const read=()=>reader({fresh:true});
 json(path.join(f.root,'bundle.json'),f.bundle);
 let result=await read();assert.equal(result.wallet,true);assert.equal(result.recovery,false);
 assert.equal(result.owner_review.required,20);
 assert.equal(result.owner_review.gates.find(g=>g.name==='legal_signoff').key_id,'key-legal_approver');
 assert.match(result.owner_review.bundle_sha256,/^[a-f0-9]{64}$/);
 const firstDigest=result.owner_review.bundle_sha256;
 const index=f.bundle.attestations.findIndex(e=>e.payload.gate==='restore_drill'),original=f.bundle.attestations[index];
 f.bundle.attestations[index]=f.signed('engineering_reviewer',{...original.payload,classification:'native_volume_restore',
  recovered_engine_commits:Object.fromEntries(['uno','mahjong','skygate'].map(k=>[k,f.target.source_commits[k]]))});
 json(path.join(f.root,'bundle.json'),f.bundle);
 result=await read();assert.equal(result.recovery,true);assert.equal(result.complete,false);
 assert.notEqual(result.owner_review.bundle_sha256,firstDigest);
 assert.ok(result.owner_review.errors.some(error=>error.includes('EVIDENCE_SET')));
 assert.equal(result.owner_review.gates.filter(g=>g.status==='PASS').length,20);
 env.XDPLAY_CERTIFICATION_OPERATOR_ID='different-wallet';
 assert.equal((await read()).wallet,false);
 env.RAILWAY_GIT_COMMIT_SHA='b'.repeat(40);
 assert.equal((await read()).recovery,false);
});

test('production legal gate takes the Owner audit receipt and final approvals bind its exact version',t=>{
 const f=fixture();t.after(f.cleanup);
 const original={method:'signed_hard_copy',target:f.target.deployment_id+'/'+f.target.source_commits.core,
  decision_id:'decision-one',verification_id:'verification-one',verified_at:f.now-2000,reference:'ARCHIVE-001',verified_by:'owner'};
 const check=ownerOriginal=>verifyEvidenceBundle(f.bundle,{registry:f.registry,evidenceRoot:f.root,expectedTarget:f.target,now:f.now,ownerOriginal});
 assert.equal(check(null).gates.legal_signoff.status,'BLOCKED');
 f.bundle.attestations=f.bundle.attestations.filter(entry=>entry.payload.gate!=='legal_signoff');
 f.bundle.ownerOriginal=original;
 assert.equal(check(null).gates.legal_signoff.status,'BLOCKED');
 assert.equal(check(original).gates.legal_signoff.method,'signed_hard_copy');
 assert.equal(check(original).ready,false);
 const digest=check(original).evidence_set_sha256;
 for(const [action,role] of [['request','release_requester'],['approve','release_approver']]){
  f.bundle.release_approvals[action]=f.signed(role,{...f.bundle.release_approvals[action].payload,evidence_set_sha256:digest});
 }
 assert.equal(check(original).ready,true);
 assert.equal(check({...original,verification_id:'verification-two'}).ready,false);
 assert.equal(check({...original,target:'wrong-release'}).gates.legal_signoff.status,'BLOCKED');
 assert.equal(check({...original,verified_at:f.now-721*3600000}).gates.legal_signoff.status,'BLOCKED');
 const archived={...original,reference:'ARCHIVE-001',scope:'archive_document',service_id:f.target.deployment_id,
  target:f.target.deployment_id+'/'+'b'.repeat(40),verified_at:f.now-1000*3600000};
 assert.equal(check(archived).gates.legal_signoff.status,'PASS');
 assert.equal(check({...archived,service_id:'another-service'}).gates.legal_signoff.status,'BLOCKED');
 assert.equal(check({...archived,target:'another-service/'+'b'.repeat(40)}).gates.legal_signoff.status,'BLOCKED');
 assert.equal(check({...archived,verified_at:f.now+1}).gates.legal_signoff.status,'BLOCKED');
 assert.equal(check({...archived,reference:''}).gates.legal_signoff.status,'BLOCKED');
 assert.equal(check(null).ready,false);
});

test('provider release signatures bind the Owner receipt and native restores independently of operator wallets', t=>{
 const f=fixture(); t.after(f.cleanup);
 const original={method:'signed_hard_copy',target:f.target.deployment_id+'/'+f.target.source_commits.core,
  decision_id:'owner-decision',verification_id:'owner-verification',verified_at:f.now-1000};
 const check=(ownerOriginal=original)=>verifyEvidenceBundle(f.bundle,{
  registry:f.registry,evidenceRoot:f.root,expectedTarget:f.target,now:f.now,ownerOriginal
 });
 const restore=f.bundle.attestations.findIndex(entry=>entry.payload.gate==='restore_drill');
 const failed=check().provider_release;
 assert.equal(failed.gates.restore_drill.status,'BLOCKED');
 f.bundle.attestations[restore]=f.signed('engineering_reviewer',{...f.bundle.attestations[restore].payload,
  classification:'native_volume_restore',recovered_engine_commits:f.target.source_commits});
 const wallet=f.bundle.attestations.find(entry=>entry.payload.gate==='wallet_external_operator');
 f.bundle.attestations=f.bundle.attestations.filter(entry=>entry!==wallet);
 const hash=check().provider_release.evidence_set_sha256;
 f.bundle.provider_release_approvals=f.bundle.release_approvals;
 assert.equal(check().provider_release.ready,false);
 f.bundle.provider_release_approvals=Object.fromEntries(
  [['request','release_requester'],['approve','release_approver']].map(([action,role])=>
   [action,f.signed(role,{...f.bundle.release_approvals[action].payload,gate:'provider_go_live_'+action,evidence_set_sha256:hash})]));
 assert.equal(check().provider_release.ready,true);
 const inbox={id:'test',current:true,requester:'staff-a',approver:'staff-b',request:{at:f.now-500,digest:hash},
  approval:{at:f.now,prior:f.now-500,digest:hash}};
 const byInbox=receipt=>verifyEvidenceBundle(f.bundle,{registry:f.registry,evidenceRoot:f.root,expectedTarget:f.target,
  now:f.now,ownerOriginal:original,providerInboxReceipt:receipt}).provider_release.ready;
 assert.equal(byInbox(inbox),true);
 assert.equal(byInbox({...inbox,requester:inbox.approver}),false);
 assert.equal(byInbox({...inbox,current:false}),false);
 assert.equal(byInbox({...inbox,approval:null}),false);
 assert.equal(byInbox({...inbox,request:{at:f.now-86400000,digest:hash}}),false);
 assert.equal(byInbox({...inbox,approval:{...inbox.approval,digest:'different'}}),false);
 assert.equal(check().ready,false);
 assert.deepEqual(check().operator_wallet_ids,[]);
 f.bundle.attestations.unshift(wallet);
 assert.equal(check().provider_release.ready,true);
 assert.equal(check(null).provider_release.ready,false);
 assert.equal(check({...original,verification_id:'new-receipt'}).provider_release.ready,false);
 f.bundle.attestations=f.bundle.attestations.filter(entry=>entry.payload.gate!=='wallet_reference');
 assert.equal(check().provider_release.gates.wallet_reference.status,'BLOCKED');
 assert.equal(check().provider_release.ready,false);
});

test('wallet conformance belongs only to each independently certified operator', t=>{
 const f=fixture(); t.after(f.cleanup);
 const base=f.bundle.attestations.find(entry=>entry.payload.gate==='wallet_external_operator').payload;
 const receipt=(id,changes={})=>f.signed('operator_certifier',{...base,external_operator_id:id,...changes});
 f.bundle.attestations.push(receipt('second-operator',{expires_at:new Date(f.now-100).toISOString()}),
  receipt('second-operator'),receipt('second-operator'),receipt('third-operator',{classification:'internal_reference_wallet_conformance'}),
  receipt('st-internal'),receipt('op_qualification_private'));
 assert.deepEqual(verify(f).operator_wallet_ids,['external-company-wallet','second-operator']);
 const certifier=f.registry.keys.find(key=>key.roles.includes('operator_certifier'));
 certifier.person_id='engineer';
 assert.deepEqual(verify(f).operator_wallet_ids,[]);
 certifier.revoked=true;
 assert.deepEqual(verify(f).operator_wallet_ids,[]);
});

test('operator panel verifies the registered wallet callback, currency and protocol',t=>{
 const f=fixture(); t.after(f.cleanup);
 const profile={id:'op_tenant',environment:'production',wallet_url:'https://wallet.example/callback',currency:'COIN',scale:2,wallet_protocol_version:2};
 const payload=f.bundle.attestations.find(entry=>entry.payload.gate==='wallet_external_operator').payload;
 f.bundle.attestations.push(f.signed('operator_certifier',{...payload,external_operator_id:profile.id,wallet_profile_sha256:walletProfileDigest(profile)}));
 const receipts=verify(f).operator_wallet_profiles;
 assert.deepEqual(certifiedWalletProfiles([profile],receipts),[profile.id]);
 for (const change of [{id:'op_other'},{environment:'sandbox'},{wallet_url:'https://wallet.example/test'},
  {currency:'OTHER'},{scale:0},{wallet_protocol_version:1}]) {
  assert.deepEqual(certifiedWalletProfiles([{...profile,...change}],receipts),[]);
 }
});
