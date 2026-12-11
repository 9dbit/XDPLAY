import {ownerLegalStatus, recordOwnerLegal} from '../lib/owner-legal.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Core} from '../lib/core.mjs';
import {StaffAuth} from '../lib/staff-auth.mjs';
import {requireStaff} from '../lib/staff-policy.mjs';
import {base32,totp,matchTotp,hashPassword,verifyPassword} from '../lib/staff-crypto.mjs';
import {random,sha} from '../lib/security.mjs';

const error=code=>e=>e.code===code;
const password='unit-test-only-'+random(24);
function fixture(t,environment='sandbox'){
 const dir=mkdtempSync(join(tmpdir(),'st-staff-unit-'));let now=1900000000000;
 const env={NODE_ENV:'test',CORE_ENVIRONMENT:environment,CORE_DEPLOYMENT_ID:'test-staff-'+environment,PANEL_SESSION_SECRET:random(40),PANEL_ADMIN_PASSWORD:'shared-test-'+random(24),CORE_DB_PATH:join(dir,'core.sqlite'),CORE_PUBLIC_ORIGIN:'http://127.0.0.1:18080',UNO_PROVIDER_ORIGIN:'http://127.0.0.1:18081'};
 let core=new Core({env,clock:()=>now}),staff=new StaffAuth(core);
 t.after(()=>{core.close();rmSync(dir,{recursive:true,force:true});});
 return {env,now:()=>now,tick:ms=>now+=ms,get core(){return core;},get staff(){return staff;},restart(){core.close();core=new Core({env,clock:()=>now});staff=new StaffAuth(core);}};
}
async function owner(f){
 const pending=await f.staff.bootstrap({role:'admin'},{username:'fixture-owner',display_name:'Unit Test Owner',person_ref:'fixture-person-owner',password,admin_password:f.env.PANEL_ADMIN_PASSWORD});
 const signed=f.staff.confirmEnrollment({enrollment_token:pending.enrollment_token,code:totp(pending.secret,{time:f.now()-30000})},'unit');
 return {...signed,secret:pending.secret,get session(){return f.staff.session(signed.token);}};
}
async function member(f,admin,role,name=role){
 const invite=f.staff.invite(admin.session,{username:'fixture-'+name,display_name:'Unit Test '+name,person_ref:'fixture-person-'+name,role});
 const pending=await f.staff.activate({activation_token:invite.activation_token,password},'unit');
 const signed=f.staff.confirmEnrollment({enrollment_token:pending.enrollment_token,code:totp(pending.secret,{time:f.now()-30000})},'unit');
 return {...signed,secret:pending.secret,id:invite.staff.id,get session(){return f.staff.session(signed.token);}};
}

test('new authenticator entries use matching XDPLAY account and issuer labels',async t=>{
 for(const [environment,issuer] of [['production','XDPLAY'],['sandbox','XDPLAY sandbox'],['preproduction','XDPLAY preproduction']]){
  const f=fixture(t,environment);
  const pending=await f.staff.bootstrap({role:'admin'},{username:'qa+owner',display_name:'Unit Owner',person_ref:'fixture-owner',password,admin_password:f.env.PANEL_ADMIN_PASSWORD});
  const uri=new URL(pending.otpauth_uri);
  assert.equal(uri.searchParams.get('issuer'),issuer);
  assert.equal(decodeURIComponent(uri.pathname.slice(1)),issuer+':qa+owner');
  assert.equal(uri.searchParams.get('secret'),pending.secret);
 }
});

test('TOTP matches RFC 6238 SHA1 vectors and limits skew/replay',()=>{
 const secret=base32(Buffer.from('12345678901234567890'));
 for(const [seconds,expected] of [[59,'94287082'],[1111111109,'07081804'],[1111111111,'14050471'],[1234567890,'89005924'],[2000000000,'69279037'],[20000000000,'65353130']])assert.equal(totp(secret,{time:seconds*1000,digits:8}),expected);
 const now=1900000000000,step=Math.floor(now/30000),code=totp(secret,{time:now});
 assert.equal(matchTotp(secret,code,now),step);
 assert.equal(matchTotp(secret,code,now,step),null);
 assert.equal(matchTotp(secret,totp(secret,{step:step-2}),now),null);
 assert.equal(matchTotp(secret,'12345',now),null);
});

test('scrypt uses independent 128 MiB salts, bounds concurrent hashing to two and verifies safely',async()=>{
 const results=await Promise.allSettled([hashPassword(password),hashPassword(password),hashPassword(password)]);
 assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'fulfilled');assert.equal(results[2].status,'rejected');assert.equal(results[2].reason.code,'AUTH_BUSY');
 const [a,b]=results.slice(0,2).map(r=>r.value);
 assert.match(a,/^scrypt\$131072\$8\$1\$/);assert.notEqual(a,b);assert.ok(!a.includes(password));
 assert.equal(await verifyPassword(password,a),true);assert.equal(await verifyPassword('wrong-'+password,a),false);assert.equal(await verifyPassword(password,null),false);
 await assert.rejects(hashPassword('passwordpassword'),error('WEAK_STAFF_PASSWORD'));
});

test('first owner migration needs existing admin reauth and explicit MFA confirmation',async t=>{
 const f=fixture(t);f.core.run('INSERT INTO panel_sessions VALUES(?,?,?,?,?)',sha('old-shared-session'),'admin','existing-csrf',f.now()+100000,f.now());
 const data={username:'fixture-owner',display_name:'Unit Test Owner',person_ref:'fixture-person-owner',password,admin_password:f.env.PANEL_ADMIN_PASSWORD};
 await assert.rejects(f.staff.bootstrap({role:'auditor'},data),error('BOOTSTRAP_ADMIN_REAUTH_REQUIRED'));
 await assert.rejects(f.staff.bootstrap({role:'admin'},{...data,admin_password:'wrong'}),error('BOOTSTRAP_ADMIN_REAUTH_REQUIRED'));
 const pending=await f.staff.bootstrap({role:'admin'},data);
 assert.equal(f.staff.readiness().active_mfa_staff,0);assert.equal(f.core.get('SELECT status FROM staff_users').status,'pending_mfa');
 assert.equal(f.core.get('SELECT count(*) n FROM staff_sessions').n,0);assert.equal(f.core.get('SELECT count(*) n FROM panel_sessions').n,1);
 await assert.rejects(f.staff.bootstrap({role:'admin'},data),error('STAFF_BOOTSTRAP_CLOSED'));
 assert.throws(()=>f.staff.confirmEnrollment({enrollment_token:pending.enrollment_token,code:'invalid'},'unit'),error('INVALID_MFA_CODE'));
 const signed=f.staff.confirmEnrollment({enrollment_token:pending.enrollment_token,code:totp(pending.secret,{time:f.now()})},'unit');
 assert.equal(signed.identity.mfa_verified,true);assert.equal(signed.recovery_codes.length,8);assert.equal(f.staff.readiness().active_mfa_staff,1);
 assert.throws(()=>f.staff.confirmEnrollment({enrollment_token:pending.enrollment_token,code:totp(pending.secret,{time:f.now()})},'unit'),error('INVALID_AUTH_TOKEN'));
 const durable=JSON.stringify({users:f.core.all('SELECT * FROM staff_users'),codes:f.core.all('SELECT * FROM staff_recovery_codes'),audit:f.core.all('SELECT * FROM audit')});
 for(const secret of [password,pending.secret,pending.enrollment_token,signed.token,...signed.recovery_codes])assert.ok(!durable.includes(secret),'secret persisted in plaintext');
 f.restart();assert.equal(f.staff.session(signed.token).staff_id,signed.identity.staff.id);assert.equal(f.staff.readiness().bootstrap_available,false);
});

test('named staff role checks, distinct people, fresh MFA and immutable release approvals',async t=>{
 const f=fixture(t),a=await owner(f),b=await member(f,a,'approver'),viewer=await member(f,a,'auditor');
 const op=f.core.createOperator({name:'Unit Release Operator',games:['uno-luck']}).operator;
 assert.equal(f.staff.readiness().distinct_approvers_available,true);
 assert.throws(()=>f.staff.invite(a.session,{username:'same-human-alias',display_name:'Duplicate Fixture',person_ref:'fixture-person-owner',role:'approver'}),error('STAFF_PERSON_EXISTS'));
 assert.throws(()=>f.staff.invite(viewer.session,{username:'no-permission',display_name:'No Permission',person_ref:'fixture-no',role:'owner'}),error('STAFF_PERMISSION_DENIED'));
 assert.throws(()=>f.core.requestRelease(op.id,'uno-luck','sandbox'),error('NAMED_STAFF_REQUIRED'));
 assert.throws(()=>f.core.requestRelease(op.id,'uno-luck','production'),error('PRODUCTION_LOCKED'));
 const r=f.core.requestRelease(op.id,'uno-luck','sandbox',a.session);
 assert.equal(r.requested_by,'staff:'+a.identity.staff.id);
 assert.throws(()=>f.core.advanceRelease(r.id,'approve',b.session),error('INVALID_RELEASE_TRANSITION'));
 f.core.advanceRelease(r.id,'validate',a.session);
 assert.throws(()=>f.core.advanceRelease(r.id,'approve',a.session),error('INDEPENDENT_APPROVER_REQUIRED'));
 assert.equal(f.core.get("SELECT count(*) n FROM audit WHERE event='release.approval_denied'").n,1);
 assert.throws(()=>f.core.advanceRelease(r.id,'approve',viewer.session),error('STAFF_PERMISSION_DENIED'));
 assert.throws(()=>f.core.advanceRelease(r.id,'approve',{kind:'staff',id_hash:sha('forged')}),error('NAMED_STAFF_REQUIRED'));
 const approved=f.core.advanceRelease(r.id,'approve',b.session);assert.equal(approved.approved_by,'staff:'+b.id);
 assert.equal(f.core.advanceRelease(r.id,'activate',a.session).status,'activated');
 assert.throws(()=>f.core.run("UPDATE staff_release_signoffs SET staff_id=? WHERE release_id=?",a.identity.staff.id,r.id),/immutable/);
 f.tick(10*60000+1);assert.throws(()=>requireStaff(f.core,b.session,'release:approve'),error('MFA_STEP_UP_REQUIRED'));
 const code=totp(b.secret,{time:f.now()});f.staff.stepUp(b.session,{code});assert.equal(requireStaff(f.core,b.session,'release:approve').staff_id,b.id);
 assert.throws(()=>f.staff.stepUp(b.session,{code}),error('INVALID_MFA_CODE'));
});

test('single-use recovery grants limited access and requires re-enrollment before release',async t=>{
 const f=fixture(t),a=await owner(f),challenge=await f.staff.login({username:'fixture-owner',password},'unit');
 const recovered=f.staff.verifyMfa({challenge:challenge.challenge,recovery_code:a.recovery_codes[0]},'unit'),limited=f.staff.session(recovered.token);
 assert.equal(limited.role,'auditor');assert.equal(recovered.identity.mfa_verified,false);assert.deepEqual(recovered.identity.permissions,[]);
 assert.throws(()=>requireStaff(f.core,limited,'release:approve'),error('TOTP_REQUIRED'));
 const again=await f.staff.login({username:'fixture-owner',password},'unit');
 assert.throws(()=>f.staff.verifyMfa({challenge:again.challenge,recovery_code:a.recovery_codes[0]},'unit'),error('INVALID_MFA_CODE'));
 const pending=await f.staff.resetMfa(limited,{current_password:password});
 assert.equal(f.staff.session(a.token),null);assert.equal(f.staff.session(recovered.token),null);assert.equal(f.core.get('SELECT count(*) n FROM staff_recovery_codes').n,0);
 const signed=f.staff.confirmEnrollment({enrollment_token:pending.enrollment_token,code:totp(pending.secret,{time:f.now()})},'unit');
 assert.equal(signed.identity.mfa_verified,true);assert.notEqual(pending.secret,a.secret);assert.equal(signed.recovery_codes.length,8);
});

test('revocation and role changes survive restart and invalidate approved authority',async t=>{
 const f=fixture(t),a=await owner(f),b=await member(f,a,'approver');
 const op=f.core.createOperator({name:'Unit Revocation Operator',games:['uno-luck']}).operator;
 const r=f.core.requestRelease(op.id,'uno-luck','sandbox',a.session);f.core.advanceRelease(r.id,'validate',a.session);f.core.advanceRelease(r.id,'approve',b.session);
 assert.throws(()=>f.staff.update(a.session,a.identity.staff.id,{status:'disabled'}),error('LAST_OWNER_PROTECTED'));
 f.staff.revoke(a.session,b.id);assert.equal(f.staff.session(b.token),null);
 assert.throws(()=>f.core.advanceRelease(r.id,'activate',a.session),error('INDEPENDENT_APPROVAL_REQUIRED'));
 f.restart();assert.equal(f.staff.session(b.token),null);
 const challenge=await f.staff.login({username:'fixture-approver',password},'unit');
 const signed=f.staff.verifyMfa({challenge:challenge.challenge,code:totp(b.secret,{time:f.now()})},'unit');assert.ok(f.staff.session(signed.token));
 f.staff.update(a.session,b.id,{role:'auditor'});assert.equal(f.staff.session(signed.token),null);
 assert.throws(()=>f.core.advanceRelease(r.id,'activate',a.session),error('INDEPENDENT_APPROVAL_REQUIRED'));
});

test('MFA attempt budgets persist when enrollment challenges are replaced and on restart',async t=>{
 const f=fixture(t),a=await owner(f);
 for(let i=0;i<10;i++)f.staff.consumeLimit('mfa-account',a.identity.staff.id,10);
 f.restart();assert.throws(()=>f.staff.stepUp(a.session,{code:totp(a.secret,{time:f.now()})}),error('AUTH_RATE_LIMITED'));
 f.tick(10*60000+1);f.staff.stepUp(a.session,{code:totp(a.secret,{time:f.now()})});
 assert.equal(f.staff.identity(a.session).mfa_fresh,true);
});

test('Owner legal decisions require fresh MFA and bind a review reference to the exact release',async t=>{
 const f=fixture(t,'production'),a=await owner(f),b=await member(f,a,'approver');
 f.env.RAILWAY_GIT_COMMIT_SHA='a'.repeat(40);
 const start=ownerLegalStatus(f.core);
 assert.equal(start.approved,false);
 const input={decision:'approve',reference:'LEGAL-2026-12',target:start.target,previous_decision:null};
 assert.throws(()=>recordOwnerLegal(f.core,b.session,input),error('STAFF_PERMISSION_DENIED'));
 const result=recordOwnerLegal(f.core,a.session,input);
 assert.equal(result.approved,true);
 assert.throws(()=>recordOwnerLegal(f.core,a.session,input),error('LEGAL_DECISION_CHANGED'));
 f.env.RAILWAY_GIT_COMMIT_SHA='b'.repeat(40);
 assert.equal(ownerLegalStatus(f.core).approved,false);
 assert.throws(()=>recordOwnerLegal(f.core,a.session,input),error('LEGAL_RELEASE_TARGET_CHANGED'));
 f.env.RAILWAY_GIT_COMMIT_SHA='a'.repeat(40);
 const withdrawal={...input,decision:'withdraw',previous_decision:result.decision_id};
 assert.equal(recordOwnerLegal(f.core,a.session,withdrawal).approved,false);
 f.tick(11*60000);
 assert.throws(()=>recordOwnerLegal(f.core,a.session,input),error('MFA_STEP_UP_REQUIRED'));
 assert.equal(f.core.all("SELECT id FROM audit WHERE event='release.owner_legal_decision'").length,2);
});

test('only an Owner with fresh MFA can verify a signed original in company custody',async t=>{
 const f=fixture(t,'production'),a=await owner(f),reviewer=await member(f,a,'approver');
 f.env.RAILWAY_GIT_COMMIT_SHA='a'.repeat(40);
 const first=ownerLegalStatus(f.core);
 const verify={decision:'verify_original',reference:'ARCHIVE-001',target:first.target,previous_decision:null,original_inspected:true};
 assert.throws(()=>recordOwnerLegal(f.core,reviewer.session,verify),error('STAFF_PERMISSION_DENIED'));
 assert.throws(()=>recordOwnerLegal(f.core,a.session,{...verify,original_inspected:false}),error('SIGNED_ORIGINAL_CONFIRMATION_REQUIRED'));
 assert.throws(()=>recordOwnerLegal(f.core,a.session,verify),error('OWNER_APPROVAL_REQUIRED'));
 const approved=recordOwnerLegal(f.core,a.session,{...verify,decision:'approve'});
 assert.equal(approved.signed_original,null);
 const existing={...verify,previous_decision:approved.decision_id};
 assert.throws(()=>recordOwnerLegal(f.core,a.session,{...existing,reference:'WRONG-001'}),error('LEGAL_REFERENCE_MISMATCH'));
 const checked=recordOwnerLegal(f.core,a.session,existing);
 assert.equal(checked.signed_original.reference,verify.reference);
 assert.equal(recordOwnerLegal(f.core,a.session,existing).signed_original.verification_id,checked.signed_original.verification_id);
 const withdraw=recordOwnerLegal(f.core,a.session,{...existing,decision:'withdraw'});
 assert.equal(withdraw.signed_original,null);
 const reapproved=recordOwnerLegal(f.core,a.session,{...verify,previous_decision:withdraw.decision_id,approve_release:true});
 assert.notEqual(reapproved.signed_original.decision_id,checked.signed_original.decision_id);
 f.restart();
 assert.equal(ownerLegalStatus(f.core).signed_original.verification_id,reapproved.signed_original.verification_id);
 f.env.RAILWAY_GIT_COMMIT_SHA='b'.repeat(40);
 const afterDeploy=ownerLegalStatus(f.core);
 assert.equal(afterDeploy.approved,false);
 assert.deepEqual(afterDeploy.signed_original,reapproved.signed_original);
 assert.equal(afterDeploy.signed_original.target,first.target);
 const releaseApproval=recordOwnerLegal(f.core,a.session,{decision:'approve',reference:verify.reference,
  target:afterDeploy.target,previous_decision:afterDeploy.decision_id});
 assert.equal(releaseApproval.approved,true);
 assert.deepEqual(releaseApproval.signed_original,reapproved.signed_original);
 f.tick(11*60000);
 assert.throws(()=>recordOwnerLegal(f.core,a.session,existing),error('MFA_STEP_UP_REQUIRED'));
 f.tick(720*3600000);
 f.restart();
 assert.deepEqual(ownerLegalStatus(f.core).signed_original,reapproved.signed_original);
});

test('changing or withdrawing an archive reference invalidates the original across redeploy and rollback',async t=>{
 const f=fixture(t,'production'),a=await owner(f);
 const write=(decision,reference)=>{const {target,decision_id}=ownerLegalStatus(f.core);
  return recordOwnerLegal(f.core,a.session,{target,previous_decision:decision_id,decision,reference,original_inspected:true,approve_release:true});};
 f.env.RAILWAY_GIT_COMMIT_SHA='a'.repeat(40);
 const first=write('verify_original','ARCHIVE-001').signed_original;
 f.env.RAILWAY_GIT_COMMIT_SHA='b'.repeat(40);
 assert.equal(write('withdraw','ARCHIVE-001').signed_original,null);
 f.env.RAILWAY_GIT_COMMIT_SHA='a'.repeat(40);
 assert.equal(ownerLegalStatus(f.core).signed_original,null);
 const second=write('verify_original','ARCHIVE-002').signed_original;
 assert.notEqual(second.verification_id,first.verification_id);
 f.env.RAILWAY_GIT_COMMIT_SHA='c'.repeat(40);
 assert.equal(write('approve','ARCHIVE-003').signed_original,null);
 f.env.RAILWAY_GIT_COMMIT_SHA='d'.repeat(40);
 assert.equal(write('approve','ARCHIVE-002').signed_original,null);
});

async function testPasskey(){
 const {createHash,generateKeyPairSync,sign,randomBytes}=await import('node:crypto');
 const {isoCBOR}=await import('@simplewebauthn/server/helpers');
 const rp=createHash('sha256').update('xd-play.com').digest(),id=randomBytes(32),pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const jwk=pair.publicKey.export({format:'jwk'}),encode=x=>Buffer.from(x).toString('base64url');
 const cose=isoCBOR.encode(new Map([[1,2],[3,-7],[-1,1],[-2,Buffer.from(jwk.x,'base64url')],[-3,Buffer.from(jwk.y,'base64url')]]));
 const client=(type,challenge)=>Buffer.from(JSON.stringify({type,challenge,origin:'https://xd-play.com'}));
 const identity={type:'public-key',id:encode(id),rawId:encode(id),clientExtensionResults:{}};
 const auth=Buffer.concat([rp,Buffer.from([0x45,0,0,0,0]),Buffer.alloc(16),Buffer.from([0,id.length]),id,cose]);
 return {
  registration(challenge){
   return {...identity,response:{clientDataJSON:encode(client('webauthn.create',challenge)),
    attestationObject:encode(isoCBOR.encode(new Map([['fmt','none'],['authData',auth],['attStmt',new Map()]])))}};
  },
  assertion(challenge,counter){
   const bytes=client('webauthn.get',challenge),authenticator=Buffer.concat([rp,Buffer.from([5,0,0,0,counter])]);
   return {...identity,response:{clientDataJSON:encode(bytes),authenticatorData:encode(authenticator),
    signature:encode(sign('sha256',Buffer.concat([authenticator,createHash('sha256').update(bytes).digest()]),pair.privateKey))}};
  }
 };
}

test('assigned reviewer passkey binds the exact recovery report and active production deployment',async t=>{
 const {assignReview,finishReview,recoveryInbox,recoveryReceipt,reviewOptions}=await import('../lib/recovery-review.mjs');
 const f=fixture(t,'production'),a=await owner(f),b=await member(f,a,'auditor'),other=await member(f,a,'auditor','other');
 const c=f.core,coreCommit='a'.repeat(40),engineCommit='b'.repeat(40),date=new Date(f.now()-1000).toISOString();
 c.env.RAILWAY_GIT_COMMIT_SHA=coreCommit;c.env.RAILWAY_DEPLOYMENT_ID='qa-rollout';
 const files={'LAPORAN.md':'QA fixture only','drill-scope.json':JSON.stringify({scope_limit:'Empty journals'}),
  'target-for-comparison.json':JSON.stringify({environment:'production',deployment_id:c.deploymentIdentity.deployment_id,
   source_commits:{core:'c'.repeat(40),uno:engineCommit,mahjong:engineCommit,skygate:engineCommit}})};
 for(const [engine,game] of Object.entries({uno:'uno-luck',mahjong:'mahjong-wild',skygate:'skygate-5000'})){
  const base={engine,engine_commit:engineCommit,sha256:'d'.repeat(64),ciphertext_sha256:'f'.repeat(64),source_service_id:game+'-prod',
   source_volume_id:'source-vol',test_volume_id:'new-vol',test_service_id:'recovery',completed_at:date,rows:{sessions:0}};
  files[engine+'.json']=JSON.stringify({backup:{...base,game:engine,verified_at:date},restore:{...base,event:'xdplay.native_drill.restore',
   test_deployment_id:'first',snapshot_at:date},reopen:{...base,event:'xdplay.native_drill.reopen',test_deployment_id:'second'}});
  c.run("UPDATE games SET health='ok',health_json=?,checked_at=? WHERE id=?",JSON.stringify({source_commit:engineCommit,
   deployment_identity:{environment:'production',game_id:game,core_deployment_id:c.deploymentIdentity.deployment_id,identity_bound:true,deployment_id:game+'-prod'}}),f.now(),game);
 }
 const record=assignReview(c,a.session,{files,reviewer:b.id,previous:null});
 const view=recoveryInbox(c,b.session).review,request={...record,digest:view.digest};
 assert.equal(recoveryInbox(c,other.session).review,null);
 await assert.rejects(reviewOptions(c,other.session,{...request,action:'register'}),error('ASSIGNED_REVIEWER_REQUIRED'));
 const device=await testPasskey(),register={...request,action:'register'},options=await reviewOptions(c,b.session,register);
 await finishReview(c,b.session,{...register,response:device.registration(options.challenge)});
 assert.equal(recoveryInbox(c,b.session).registered,true);
 const decision=async(req,action,counter)=>{
  const options=await reviewOptions(c,b.session,{...req,action});
  return {...req,action,response:device.assertion(options.challenge,counter)};
 };
 const proof=await decision(request,'approve',1);
 await finishReview(c,b.session,proof);assert.equal(recoveryReceipt(c).digest,request.digest);
 await assert.rejects(finishReview(c,b.session,proof),error('REVIEW_CHANGED'));
 c.env.RAILWAY_DEPLOYMENT_ID='different-rollout';assert.equal(recoveryReceipt(c),null);c.env.RAILWAY_DEPLOYMENT_ID='qa-rollout';
 const next=assignReview(c,a.session,{files:{...files,'LAPORAN.md':'Revised QA report'},reviewer:b.id,previous:record.id});
 assert.equal(recoveryReceipt(c),null);
 const revised={id:next.id,digest:recoveryInbox(c,b.session).review.digest};assert.notEqual(revised.digest,request.digest);
 await finishReview(c,b.session,await decision(revised,'retest',2));
 assert.equal(recoveryInbox(c,b.session).review.status,'retest');assert.equal(recoveryReceipt(c),null);
});

test('two enrolled people request and approve one provider revision with their own passkeys',async t=>{
 const {assignProviderSigners,confirmProvider,providerOptions,providerSigningReceipt,providerInbox}=await import('../lib/provider-signing.mjs');
 const f=fixture(t,'production'),o=await owner(f),a=await member(f,o,'operator'),b=await member(f,o,'approver');
 const c=f.core;c.env.RAILWAY_GIT_COMMIT_SHA='a'.repeat(40);c.env.RAILWAY_DEPLOYMENT_ID='candidate-rollout';
 const assignment={requester:a.id,approver:b.id,previous:null};
 assert.throws(()=>assignProviderSigners(c,a.session,assignment),error('STAFF_PERMISSION_DENIED'));
 assert.throws(()=>assignProviderSigners(c,o.session,{...assignment,approver:a.id}),error('INDEPENDENT_RELEASE_SIGNERS_REQUIRED'));
 const {id}=assignProviderSigners(c,o.session,assignment);
 const digest='b'.repeat(64),evidence={pending:['wallet_reference'],evidence_set_sha256:digest};
 const read=async()=>evidence;
 const make=async(user,action)=>providerOptions(c,user.session,{action,digest,id},read);
 const finish=async(user,action,response)=>confirmProvider(c,user.session,{action,digest,id,response},read);
 const devices=[];
 for(const u of [a,b]){
  const device=await testPasskey(),opts=await make(u,'register');
  await finish(u,'register',device.registration(opts.challenge));devices.push(device);
 }
 await assert.rejects(make(a,'request'),error('CURRENT_RELEASE_EVIDENCE_REQUIRED'));
 evidence.pending=[];
 await assert.rejects(make(b,'approve'),error('CURRENT_RELEASE_EVIDENCE_REQUIRED'));
 await assert.rejects(make(a,'approve'),error('ASSIGNED_SIGNER_REQUIRED'));
 const challenge=(await make(a,'request')).challenge;
 const assertion=devices[0].assertion(challenge,1);
 await finish(a,'request',assertion);
 await assert.rejects(finish(a,'request',assertion),error('REVIEW_CHALLENGE_CHANGED'));
 const stale=(await make(b,'approve')).challenge;evidence.evidence_set_sha256='f'.repeat(64);
 await assert.rejects(finish(b,'approve',devices[1].assertion(stale,1)),error('CURRENT_RELEASE_EVIDENCE_REQUIRED'));
 evidence.evidence_set_sha256=digest;
 await finish(b,'approve',devices[1].assertion((await make(b,'approve')).challenge,2));
 const receipt=providerSigningReceipt(c);assert.equal(receipt.approval.digest,digest);
 assert.equal(receipt.approval.prior,receipt.request.at);assert.notEqual(receipt.requester,receipt.approver);
 c.env.RAILWAY_DEPLOYMENT_ID='another-rollout';assert.equal(providerSigningReceipt(c).current,false);
 c.env.RAILWAY_DEPLOYMENT_ID='candidate-rollout';c.run('UPDATE staff_users SET auth_version=auth_version+1 WHERE id=?',b.id);
 assert.equal(providerInbox(c,a.session,evidence).review.current,false);
});

test('wallet reference review requires all 17 deployed checks, a restart and matched ledger on the active wallet source',async t=>{
 const {assignWalletReview,inspectWalletReview,walletReceipt,walletReviewInbox}=await import('../lib/wallet-reference-review.mjs');
 const f=fixture(t,'production'),o=await owner(f),reviewer=await member(f,o,'auditor'),c=f.core;
 const target={service:'production-core',core:'a'.repeat(40),rollout:'active',wallet:'b'.repeat(40),qa_runner:'qa-runner',qa_wallet:'qa-wallet',qa_core:'qa-core'};
 const date=new Date(f.now()-1000).toISOString();
 const report={schema_version:1,classification:'internal_reference_wallet_conformance',external_operator_certified:false,status:'PASS',
  started_at:date,finished_at:date,run_id:'test-wallet-conformance',environment:'preproduction',
  runner:{source_commit:'c'.repeat(40),deployment_id:'qa-runner',step_id:'wallet-conformance',location:'dedicated_preproduction_service',
   wallet:{source_commit:target.wallet,deployment_id:target.qa_wallet,environment:'preproduction',process_boot_id:'before'},
   core:{source_commit:'d'.repeat(40),deployment_id:target.qa_core,environment:'preproduction'}},
  restart:{source_commit:target.wallet,deployment_id:target.qa_wallet,requested_at:date,observed_at:date,process_boot_id_before:'before',process_boot_id_after:'after'},
  ledger:{status:'matched',transactions:13,ledger_entries:12,accounts:1,errors:0},
  cases:['seed_is_authenticated_and_idempotent','balance','debit_credit_exactly_once','insufficient_funds_persistently_rejected',
   'refund_exactly_once','idempotency_conflict_and_double_close_rejected','invalid_signature_replay_stale_environment_audience',
   'cross_operator_and_currency_mismatch','before_disconnect_recovery','after_disconnect_recovery','before_timeout_recovery','after_timeout_recovery',
   'pending_then_status_then_retry','network_partition_then_recovery','operator_rejection_is_durable',
   'process_restart_preserves_committed_receipts_and_replay','authoritative_ledger_reconciliation'].map(name=>({name,status:'PASS'}))};
 const invalid=error('DEPLOYED_WALLET_CONFORMANCE_REPORT_REQUIRED');
 assert.throws(()=>inspectWalletReview(report,{...target,wallet:'e'.repeat(40)},f.now()),invalid);
 for(const changed of [{cases:report.cases.slice(1)},{restart:{...report.restart,process_boot_id_after:'before'}},
  {ledger:{...report.ledger,errors:1}},{status:'FAIL'},{finished_at:'2000-01-01T00:00:00Z'}])
  assert.throws(()=>inspectWalletReview({...report,...changed},target,f.now()),invalid);
 const {id}=assignWalletReview(c,o.session,{reviewer:reviewer.id,previous:null,report},target);
 assert.equal(walletReceipt(c,target),null);
 assert.equal(walletReviewInbox(c,reviewer.session,target).review.id,id);
 assert.throws(()=>assignWalletReview(c,o.session,{reviewer:reviewer.id,previous:null,report},target),error('REVIEW_CHANGED'));
});

test('technical inbox requires a named reviewer passkey bound to the actual Ed25519 attestation and active target',async t=>{
 const {technicalOptions,technicalConfirm,technicalInbox,assignTechnical,technicalPacket,technicalProvider,technicalTarget}=await import('../lib/technical-review.mjs');
 const {attestationBytes,verifyEvidenceBundle}=await import('../lib/release-evidence.mjs');
 const {generateKeyPairSync,sign}=await import('node:crypto');
 const f=fixture(t,'production'),o=await owner(f),r=await member(f,o,'auditor'),other=await member(f,o,'auditor','second'),c=f.core;
 c.isolation={ok:true};
 Object.assign(c.env,{RAILWAY_GIT_COMMIT_SHA:'a'.repeat(40),RAILWAY_DEPLOYMENT_ID:'roll-1',XDPLAY_WALLET_QA_RUNNER_ID:'qa-runner',
  CORE_ALLOWED_WALLET_ORIGINS:'https://wallet.example.test',CORE_ISOLATION_MANIFEST_JSON:JSON.stringify({environments:[
   {environment:'production',origins:{wallet:'https://wallet.example.test'},services:{wallet:'wallet-prod'}},{environment:'preproduction',services:{wallet:'wallet-qa',core:'core-qa'}}]})});
 t.mock.method(globalThis,'fetch',async()=>Response.json({ok:true,service:'xdplay-reference-wallet',source_commit:'f'.repeat(40),
  identity:{environment:'production',deployment_id:'wallet-prod',core_audience:c.deploymentIdentity.deployment_id}}));
 for(const game of ['uno-luck','mahjong-wild','skygate-5000']){
  c.run("UPDATE games SET health='ok',health_json=?,checked_at=? WHERE id=?",JSON.stringify({source_commit:'e'.repeat(40),deployment_identity:{
   environment:'production',game_id:game,core_deployment_id:c.deploymentIdentity.deployment_id,identity_bound:true,deployment_id:'prod-'+game}}),f.now(),game);
 }
 const wallet={service:c.deploymentIdentity.deployment_id,core:c.env.RAILWAY_GIT_COMMIT_SHA,rollout:'roll-1',wallet:'f'.repeat(40)};
 const target=technicalTarget(c,wallet);
 const draft={gate:'math_rng_review',independentReviewer:true,reviewer:r.id,previous:null,target,observed_at:new Date(f.now()-5000).toISOString(),files:[{name:'report.txt',content:'Local test material for math.'}]};
 const note={classification:'provider_gate_observation',target,gate:draft.gate,observed_at:draft.observed_at,status:'PASS',finding:'Fixture confirms the example material.',evidence:[{name:'report.txt',sha256:sha(draft.files[0].content)}]};
 draft.files.push({name:'observation.json',content:JSON.stringify(note)});
 assert.throws(()=>assignTechnical(c,r.session,draft,target),error('STAFF_PERMISSION_DENIED'));
 assert.throws(()=>assignTechnical(c,o.session,{...draft,target:{...target,environment:'sandbox'}},target),error('RELEASE_TARGET_MISMATCH'));
 assert.throws(()=>assignTechnical(c,o.session,{...draft,gate:'wallet_external_operator'},target),error('TECHNICAL_EVIDENCE_REQUIRED'));
 assert.throws(()=>assignTechnical(c,o.session,{...draft,gate:'load_1000'},target),error('PASSING_NATIVE_REPORT_REQUIRED'));
 const {id}=assignTechnical(c,o.session,draft,target),device=await testPasskey(),register={id,action:'register'};
 assert.equal(technicalInbox(c,other.session,target).rows.length,0);
 await assert.rejects(technicalOptions(c,other.session,register),error('ASSIGNED_REVIEWER_REQUIRED'));
 const opts=await technicalOptions(c,r.session,register);
 await technicalConfirm(c,r.session,{...register,response:device.registration(opts.challenge)});
 const payload=technicalInbox(c,r.session,target).rows[0].payload;
 const make=()=>{const pair=generateKeyPairSync('ed25519');return {id,action:'approve',reviewed:true,independent:true,
  spki:pair.publicKey.export({format:'der',type:'spki'}).toString('base64url'),signature:sign(null,attestationBytes(payload),pair.privateKey).toString('base64url')};};
 const proposal=make();
 assert.equal(attestationBytes(payload).toString(),'softtech.release.attestation.v1\n'+JSON.stringify(payload));
 await assert.rejects(technicalOptions(c,r.session,{...proposal,independent:false}),error('REVIEW_CONFIRMATION_REQUIRED'));
 const first=await technicalOptions(c,r.session,proposal);
 await assert.rejects(technicalConfirm(c,r.session,{...make(),response:device.assertion(first.challenge,1)}),error('REVIEW_CHALLENGE_CHANGED'));
 const second=await technicalOptions(c,r.session,proposal);
 await technicalConfirm(c,r.session,{...proposal,response:device.assertion(second.challenge,1)});
 const pack=technicalPacket(c,target);
 assert.equal(pack.registry.keys.length,1);
 const result=technicalProvider(c,target,{ownerOriginal:null,providerInboxReceipt:null,reviewReceipt:null,walletReviewReceipt:null});
 assert.equal(result.ready,false);assert.equal(result.gates.math_rng_review.status,'PASS');
 assert.equal(result.gates.legal_signoff.status,'BLOCKED');
 const changed={...pack.materials,[payload.materials[0].path]:'Changed after decision'};
 const bad=verifyEvidenceBundle(pack.bundle,{registry:pack.registry,expectedTarget:target,inboxMaterials:changed,now:f.now()});
 assert.equal(bad.gates.math_rng_review.status,'BLOCKED');
 await assert.rejects(technicalConfirm(c,r.session,{...proposal,response:device.assertion(second.challenge,1)}),error('REVIEW_CHALLENGE_CHANGED'));
 c.run('UPDATE staff_users SET auth_version=auth_version+1 WHERE id=?',r.id);
 assert.equal(technicalPacket(c,target).registry.keys.length,0);
 c.env.RAILWAY_DEPLOYMENT_ID='new-rollout';assert.equal(technicalPacket(c,target).bundle.attestations.length,0);
});
