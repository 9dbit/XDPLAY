import {randomUUID} from 'node:crypto';
import {generateAuthenticationOptions,generateRegistrationOptions,verifyAuthenticationResponse,verifyRegistrationResponse} from '@simplewebauthn/server';
import {fail,sha} from './security.mjs';
import {requireStaff} from './staff-policy.mjs';
import {canonicalJSON} from './release-evidence.mjs';

const engines={uno:'uno-luck',mahjong:'mahjong-wild',skygate:'skygate-5000'};
const commit=/^[a-f0-9]{40}$/, checksum=/^[a-f0-9]{64}$/;
const hour=3600000;
const origin='https://xd-play.com', rpID='xd-play.com';
const fileNames=['LAPORAN.md','target-for-comparison.json','drill-scope.json',...Object.keys(engines).map(n=>n+'.json')];
const same=(a,b)=>canonicalJSON(a)===canonicalJSON(b);

export function recoveryTarget(core){
 const identity=core.deploymentIdentity,revision=core.env.RAILWAY_GIT_COMMIT_SHA;
 if(identity.environment!=='production'||!commit.test(revision||'')||!core.env.RAILWAY_DEPLOYMENT_ID)return null;
 const pins={};
 for(const [engine,game] of Object.entries(engines)){
  const row=core.get('SELECT health,health_json,checked_at FROM games WHERE id=?',game);
  const evidence=JSON.parse(row?.health_json||'{}');
  const at=core.clock()-row?.checked_at, bound=evidence.deployment_identity;
  if(row?.health!=='ok'||!Number.isFinite(at)||at<0||at>120000||!commit.test(evidence.source_commit||'')||
    bound?.identity_bound!==true||typeof bound.deployment_id!=='string'||!bound.deployment_id||bound.environment!=='production'||bound.core_deployment_id!==identity.deployment_id||bound.game_id!==game)return null;
  pins[engine]={commit:evidence.source_commit,deployment:bound.deployment_id};
 }
 return {environment:'production',core:revision,service:identity.deployment_id,deployment:core.env.RAILWAY_DEPLOYMENT_ID,engines:pins};
}

export function inspectRecoveryFiles(files,target,now){
 const invalid=()=>fail(422,'INVALID_RECOVERY_MATERIAL');
 if(!files||!same(Object.keys(files).sort(),[...fileNames].sort())||
  Object.values(files).some(s=>typeof s!=='string'||!s.trim()||s.length>32000))invalid();
 const parse=name=>{try{return JSON.parse(files[name]);}catch{invalid();}};
 const original=parse('target-for-comparison.json'),scope=parse('drill-scope.json');
 if(!original||original.deployment_id!==target.service||original.environment!=='production'||!commit.test(original.source_commits?.core||'')||
    !scope?.scope_limit||typeof scope.scope_limit!=='string')invalid();
 let expires=Infinity;
 for(const engine of Object.keys(engines)){
  const {backup:b,restore:r,reopen:v}=parse(engine+'.json')||{};
  if(!b||!r||!v||b.game!==engine||r.event!=='xdplay.native_drill.restore'||v.event!=='xdplay.native_drill.reopen'||
   r.engine!==engine||v.engine!==engine||r.engine_commit!==target.engines[engine].commit||
   r.engine_commit!==v.engine_commit||r.engine_commit!==original.source_commits[engine]||
   !checksum.test(b.sha256)||!checksum.test(b.ciphertext_sha256)||
   [r,v].some(p=>p.sha256!==b.sha256||p.ciphertext_sha256!==b.ciphertext_sha256)||
   !r.test_volume_id||!r.source_volume_id||r.test_volume_id===r.source_volume_id||v.test_volume_id!==r.test_volume_id||
   !r.test_deployment_id||!v.test_deployment_id||r.test_deployment_id===v.test_deployment_id||
   r.source_service_id!==target.engines[engine].deployment||r.source_service_id!==v.source_service_id||!r.test_service_id||r.test_service_id!==v.test_service_id||
   r.test_service_id===r.source_service_id||v.source_volume_id!==r.source_volume_id||
   !r.rows||!v.rows||Object.keys(r.rows).length===0||Object.values(r.rows).some(n=>!Number.isSafeInteger(n)||n<0)||!same(r.rows,v.rows))invalid();
  const [snapshot,backup,restore,reopen]=[r.snapshot_at,b.verified_at,r.completed_at,v.completed_at].map(s=>Date.parse(s));
  if(![snapshot,backup,restore,reopen].every(Number.isFinite)||snapshot>backup||backup>restore||restore>reopen||reopen>now)invalid();
  expires=Math.min(expires,backup+25*hour,restore+168*hour);
 }
 return expires;
}

function latest(core){return core.get('SELECT * FROM recovery_reviews ORDER BY rowid DESC LIMIT 1');}
function eligible(core,row){
 const maker=core.get('SELECT * FROM staff_users WHERE id=?',row.requester);
 const reviewer=core.get('SELECT * FROM staff_users WHERE id=?',row.reviewer);
 return maker?.status==='active'&&maker.role==='owner'&&maker.auth_version===row.requester_version&&
   reviewer?.status==='active'&&reviewer.role==='auditor'&&reviewer.auth_version===row.reviewer_version&&maker.person_ref!==reviewer.person_ref;
}
function current(core,row,target){
 return row&&target&&row.target_json===canonicalJSON(target)&&eligible(core,row);
}
export function recoveryReceipt(core){
 const row=latest(core);
 if(row?.status!=='approved'||row.expires<=core.clock())return null;
 const target=recoveryTarget(core);
 if(!current(core,row,target))return null;
 return {method:'reviewer_passkey',review_id:row.id,digest:row.digest,reviewer:row.reviewer,person_ref:core.get('SELECT person_ref FROM staff_users WHERE id=?',row.reviewer).person_ref,
  reviewed_at:row.decided,expires:row.expires,target};
}
export function recoveryInbox(core,session){
 const s=requireStaff(core,session,'self:manage',{fresh:false});
 const row=latest(core),owner=s.staff_role==='owner';
 const reviewers=owner?core.all("SELECT id,username,person_ref FROM staff_users WHERE role='auditor' AND status='active' AND totp_secret_box IS NOT NULL ORDER BY username"):[];
 if(!row||(!owner&&row.reviewer!==s.staff_id))return {owner,reviewers,review:null};
 const registered=!!core.get('SELECT 1 FROM review_passkeys WHERE staff=? AND auth_version=?',s.staff_id,s.auth_version);
 return {owner,reviewers,registered,review:{id:row.id,digest:row.digest,target:JSON.parse(row.target_json),files:JSON.parse(row.files_json),
  status:row.status,reviewer:row.reviewer,expires:row.expires,current:!!current(core,row,recoveryTarget(core))}};
}
export function assignReview(core,session,data){
 const s=requireStaff(core,session,'staff:manage'),target=recoveryTarget(core);
 if(!target)fail(409,'CURRENT_ENGINE_HEALTH_REQUIRED');
 const reviewer=core.get("SELECT * FROM staff_users WHERE id=? AND role='auditor' AND status='active' AND totp_secret_box IS NOT NULL",String(data.reviewer));
 if(!reviewer||reviewer.person_ref===s.person_ref)fail(422,'INDEPENDENT_TECHNICAL_REVIEWER_REQUIRED');
 const expires=inspectRecoveryFiles(data.files,target,core.clock()),id=randomUUID();
 const digest=sha(canonicalJSON({target,files:data.files,reviewer:reviewer.id,requester:s.staff_id}));
 return core.transaction(()=>{
  const old=latest(core);
  if((old?.id??null)!==data.previous)fail(409,'REVIEW_CHANGED');
  if(old)core.run("UPDATE recovery_reviews SET status='superseded' WHERE id=? AND status='pending'",old.id);
  core.run("INSERT INTO recovery_reviews(id,requester,reviewer,requester_version,reviewer_version,target_json,files_json,digest,expires,status,created) VALUES(?,?,?,?,?,?,?,?,?,'pending',?)",
   id,s.staff_id,reviewer.id,s.auth_version,reviewer.auth_version,canonicalJSON(target),JSON.stringify(data.files),digest,expires,core.clock());
  core.audit('staff:'+s.staff_id,'recovery.review_requested',id,{reviewer:reviewer.id,digest});
  return {id};
 });
}
function context(core,session,data){
 const s=requireStaff(core,session,'self:manage'),row=latest(core);
 if(!row||s.staff_role!=='auditor'||row.reviewer!==s.staff_id)fail(403,'ASSIGNED_REVIEWER_REQUIRED');
 if(row.id!==data.id||row.digest!==data.digest||row.status!=='pending'||!eligible(core,row))fail(409,'REVIEW_CHANGED');
 if(!['register','approve','retest'].includes(data.action))fail(422,'INVALID_REVIEW_ACTION');
 if(data.action==='approve'&&(!current(core,row,recoveryTarget(core))||row.expires<=core.clock()))fail(409,'FRESH_RECOVERY_EVIDENCE_REQUIRED');
 const key=core.get('SELECT * FROM review_passkeys WHERE staff=? AND auth_version=?',s.staff_id,s.auth_version);
 if((data.action==='register')===Boolean(key))fail(409,key?'PASSKEY_ALREADY_REGISTERED':'PASSKEY_REQUIRED');
 return {s,row,key};
}
export async function reviewOptions(core,session,data){
 const {s,key}=context(core,session,data);
 const options=data.action==='register'?await generateRegistrationOptions({rpName:'XDPLAY',rpID,
  userID:new TextEncoder().encode(s.staff_id),userName:s.username,attestationType:'none',
  authenticatorSelection:{residentKey:'preferred',userVerification:'required'}}):
  await generateAuthenticationOptions({rpID,userVerification:'required',allowCredentials:[{id:key.id}]});
 context(core,session,data);
 core.run('DELETE FROM review_challenges WHERE expires<=?',core.clock());
 core.run('INSERT OR REPLACE INTO review_challenges VALUES(?,?,?,?,?,?)',s.id_hash,options.challenge,data.action,data.id,data.digest,core.clock()+300000);
 return options;
}
export async function finishReview(core,session,data){
 const {s,key}=context(core,session,data);
 const ch=core.get('DELETE FROM review_challenges WHERE session=? RETURNING *',s.id_hash);
 if(!ch||ch.expires<=core.clock()||ch.purpose!==data.action||ch.review_id!==data.id||ch.digest!==data.digest)fail(409,'REVIEW_CHALLENGE_CHANGED');
 const args={response:data.response,expectedChallenge:ch.value,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true};
 let verification;
 try{
  if(data.action==='register')verification=await verifyRegistrationResponse(args);
  else {
   if(data.response?.id!==key.id)throw Error('credential');
   verification=await verifyAuthenticationResponse({...args,credential:{id:key.id,publicKey:new Uint8Array(Buffer.from(key.public_key,'base64url')),counter:key.counter}});
  }
 }catch{fail(403,'PASSKEY_VERIFICATION_FAILED');}
 if(!verification.verified)fail(403,'PASSKEY_VERIFICATION_FAILED');
 return core.transaction(()=>{
  const now=context(core,session,data);
  if(core.clock()>=ch.expires||now.key?.counter!==key?.counter)fail(409,'REVIEW_CHALLENGE_CHANGED');
  if(data.action==='register'){
   const credential=verification.registrationInfo.credential;
   core.run('INSERT INTO review_passkeys VALUES(?,?,?,?,?)',credential.id,s.staff_id,s.auth_version,Buffer.from(credential.publicKey).toString('base64url'),credential.counter);
  }else{
   core.run('UPDATE review_passkeys SET counter=? WHERE id=?',verification.authenticationInfo.newCounter,key.id);
   core.run('UPDATE recovery_reviews SET status=?,decided=?,assertion_json=? WHERE id=?',data.action==='approve'?'approved':'retest',core.clock(),
    JSON.stringify({challenge:ch.value,digest:data.digest,action:data.action,response:data.response}),data.id);
  }
  core.audit('staff:'+s.staff_id,'recovery.'+data.action,data.id,{digest:data.digest,credential_id:data.response.id});
  return {verified:true};
 });
}
