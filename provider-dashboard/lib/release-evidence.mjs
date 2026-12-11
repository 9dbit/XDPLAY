/* Verifies material and human attestations; never activates a deployment.
   Trust registry must come from a separately managed, verified identity source. */
import {createPublicKey,verify,createHash} from 'node:crypto';
import {readFileSync,realpathSync,statSync} from 'node:fs';
import path from 'node:path';
export const GATE_REQUIREMENTS=Object.freeze({
 backup_uno:{role:'engineering_reviewer',max_age_hours:25},backup_mahjong:{role:'engineering_reviewer',max_age_hours:25},backup_skygate:{role:'engineering_reviewer',max_age_hours:25},
 restore_drill:{role:'engineering_reviewer',max_age_hours:168},backup_retention_rotation:{role:'engineering_reviewer',max_age_hours:168},backup_alert_delivery:{role:'engineering_reviewer',max_age_hours:168},
 environment_isolation:{role:'engineering_reviewer',max_age_hours:168},admin_mfa:{role:'security_reviewer',human:true,max_age_hours:168},api_security:{role:'security_reviewer',human:true,max_age_hours:168},
 wallet_reference:{role:'engineering_reviewer',max_age_hours:168},wallet_external_operator:{role:'operator_certifier',human:true,independent:true,max_age_hours:168},ledger_reconciliation:{role:'engineering_reviewer',max_age_hours:25},
 load_500:{role:'engineering_reviewer',max_age_hours:168},load_1000:{role:'engineering_reviewer',max_age_hours:168},soak:{role:'engineering_reviewer',max_age_hours:168},network_restart:{role:'engineering_reviewer',max_age_hours:168},
 math_rng_review:{role:'math_reviewer',human:true,independent:true,max_age_hours:720},rollback_drill:{role:'engineering_reviewer',max_age_hours:168},security_review:{role:'security_reviewer',human:true,independent:true,max_age_hours:720},legal_signoff:{role:'legal_approver',human:true,independent:true,max_age_hours:720}
});
export function canonicalJSON(value){if(value===null||typeof value==='boolean'||typeof value==='string')return JSON.stringify(value);if(typeof value==='number'){if(!Number.isFinite(value))throw Error('Non-finite number');return JSON.stringify(value);}if(Array.isArray(value))return '['+value.map(canonicalJSON).join(',')+']';if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonicalJSON(value[k])).join(',')+'}';throw Error('Unsupported canonical JSON value');}
export const attestationBytes=payload=>Buffer.from('softtech.release.attestation.v1\n'+canonicalJSON(payload),'utf8');
function date(s){return typeof s==='string'&&/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/.test(s)?Date.parse(s):NaN;}
function same(a,b){return canonicalJSON(a)===canonicalJSON(b);}
function material(file,root){if(typeof file.path!=='string'||path.isAbsolute(file.path)||file.path.split(/[\\/]/).some(p=>p==='..'||p==='')||!/^[a-f0-9]{64}$/.test(file.sha256||'')||!Number.isSafeInteger(file.size_bytes)||file.size_bytes<1||file.size_bytes>50*1024*1024)throw Error('INVALID_MATERIAL');const actual=realpathSync(path.resolve(root,file.path));if(!actual.startsWith(root+path.sep))throw Error('MATERIAL_OUTSIDE_ROOT');const stat=statSync(actual);if(!stat.isFile()||stat.size!==file.size_bytes)throw Error('MATERIAL_SIZE_MISMATCH');const data=readFileSync(actual);if(createHash('sha256').update(data).digest('hex')!==file.sha256)throw Error('MATERIAL_DIGEST_MISMATCH');return actual;}
function checkApprovals(release, actionPrefix, evidenceHash, verifyOne) {
 const people = {}, payloads = {}, errors = [];
 for (const [action, role] of [['request','release_requester'], ['approve','release_approver']]) {
  try {
   const proof = verifyOne(release?.[action], {role, human:true, max_age_hours:24});
   const p = proof.payload;
   if (p.gate !== actionPrefix + action) throw Error('APPROVAL_ACTION_MISMATCH');
   if (p.evidence_set_sha256 !== evidenceHash || typeof p.release_id !== 'string' || p.release_id.length < 8) throw Error('APPROVAL_EVIDENCE_SET_MISMATCH');
   people[action] = proof.person_id;
   payloads[action] = p;
  } catch (error) { errors.push(action + ':' + String(error.message).slice(0,120)); }
 }
 if (payloads.request && payloads.approve && (payloads.request.release_id !== payloads.approve.release_id ||
    payloads.approve.requester_person_id !== people.request)) errors.push('RELEASE_REQUEST_BINDING_MISMATCH');
 if (people.request && people.request === people.approve) errors.push('REQUESTER_AND_APPROVER_MUST_DIFFER');
 return {errors, requester_person_id:people.request || null, approver_person_id:people.approve || null};
}
// Supplied by Core after verifying named staff sessions and WebAuthn ceremonies.
function inboxApprovals(receipt, hash, now) {
 const errors=[];
 const recent=p=>p?.digest===hash && Number.isSafeInteger(p.at) && p.at<=now && now-p.at<86400000;
 if(!receipt.current || !receipt.requester || !receipt.approver || receipt.requester===receipt.approver)errors.push('CURRENT_INDEPENDENT_SIGNERS_REQUIRED');
 if(!recent(receipt.request))errors.push('request:PASSKEY_SIGNATURE_REQUIRED');
 if(!recent(receipt.approval) || !receipt.request || receipt.approval.prior!==receipt.request.at ||
    receipt.approval.at<receipt.request.at)errors.push('approve:PASSKEY_SIGNATURE_REQUIRED');
 return {errors,requester_person_id:receipt.requester,approver_person_id:receipt.approver,method:'staff_passkey'};
}
const digest = value => createHash('sha256').update(canonicalJSON(value)).digest('hex');
export function walletProfileDigest({id,environment,wallet_url,currency,scale,wallet_protocol_version}) {
 return digest({operator_id:id, environment, callback_url:wallet_url, currency, scale, protocol_version:wallet_protocol_version});
}
export function certifiedWalletProfiles(profiles, receipts) {
 const hashes = new Set(receipts.map(receipt=>receipt.operator_id + '/' + receipt.wallet_profile_sha256));
 return profiles.filter(profile=>hashes.has(profile.id + '/' + walletProfileDigest(profile))).map(profile=>profile.id);
}
export function verifyEvidenceBundle(bundle,{registry,evidenceRoot,inboxMaterials,expectedTarget,ownerOriginal,reviewReceipt,providerInboxReceipt,walletReviewReceipt,now=Date.now()}={}){
 const result={schema_version:1,ready:false,verified_at:new Date(now).toISOString(),target:expectedTarget||null,required_gates:Object.keys(GATE_REQUIREMENTS).length,gates:{},approval_errors:[],errors:[],does_not_activate_production:true};
 if(!registry||registry.schema_version!==1||!Array.isArray(registry.keys)||registry.keys.length===0){result.errors.push('NO_TRUSTED_REVIEWER_KEYS');return result;}
 if(!expectedTarget||expectedTarget.environment!=='production'||typeof expectedTarget.deployment_id!=='string'||!expectedTarget.source_commits||['core','uno','mahjong','skygate','wallet'].some(k=>!/^[a-f0-9]{40}$/.test(expectedTarget.source_commits[k]||''))){result.errors.push('INVALID_EXPECTED_TARGET');return result;}
 if(bundle?.schema_version!==1||!same(bundle.target,expectedTarget)||!Array.isArray(bundle.attestations)){result.errors.push('BUNDLE_TARGET_OR_SCHEMA_MISMATCH');return result;}
 let root;try{if(!inboxMaterials)root=realpathSync(evidenceRoot);}catch{result.errors.push('EVIDENCE_ROOT_NOT_FOUND');return result;}
 const keys=new Map(),identityConflict=new Set();for(const key of registry.keys){if(keys.has(key.key_id))identityConflict.add(key.key_id);keys.set(key.key_id,key);}
 const walletProofs=[];
 const accepted=new Map();const verifyOne=(entry,required)=>{
  if(!entry||typeof entry.key_id!=='string'||typeof entry.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(entry.signature))throw Error('MALFORMED_SIGNATURE');
  const key=keys.get(entry.key_id);if(!key||key.revoked===true||identityConflict.has(entry.key_id))throw Error('UNTRUSTED_KEY');
  if(typeof key.person_id!=='string'||key.person_id.length<3||!Array.isArray(key.roles)||!key.roles.includes(required.role))throw Error('REVIEWER_ROLE_DENIED');
  if(required.human&&key.identity_type!=='human')throw Error('HUMAN_REVIEW_REQUIRED');if(required.independent&&key.independent!==true)throw Error('INDEPENDENT_REVIEW_REQUIRED');
  if(!Number.isFinite(date(key.verified_at))||date(key.verified_at)>now||!Number.isFinite(date(key.expires_at))||date(key.expires_at)<=now)throw Error('REVIEWER_IDENTITY_NOT_CURRENT');
  const pub=createPublicKey(key.public_key_pem);if(pub.asymmetricKeyType!=='ed25519')throw Error('ED25519_REQUIRED');if(!verify(null,attestationBytes(entry.payload),pub,Buffer.from(entry.signature,'base64url')))throw Error('INVALID_SIGNATURE');
  const p=entry.payload;if(p.schema_version!==1||p.status!=='PASS'||!same(p.target,expectedTarget))throw Error('ATTESTATION_TARGET_OR_STATUS');
  const timestamp=date(p.verified_at),expires=date(p.expires_at);if(!Number.isFinite(timestamp)||timestamp>now||now-timestamp>required.max_age_hours*3600000||!Number.isFinite(expires)||expires<=now||expires<timestamp)throw Error('ATTESTATION_EXPIRED_OR_FUTURE');
  if(!Array.isArray(p.materials)||p.materials.length<1||p.materials.length>100)throw Error('MATERIAL_REQUIRED');const files=p.materials.map(f=>{
   if(!inboxMaterials)return material(f,root);
   if(typeof f.path!=='string'||!Object.hasOwn(inboxMaterials,f.path))throw Error('MATERIAL_REQUIRED');
   const body=inboxMaterials[f.path];
   if(typeof body!=='string'||Buffer.byteLength(body)!==f.size_bytes||f.size_bytes<1||createHash('sha256').update(body).digest('hex')!==f.sha256)throw Error('MATERIAL_DIGEST_MISMATCH');
   return f.path;
  });
  return {person_id:key.person_id,key_id:key.key_id,role:required.role,identity_type:key.identity_type,independent:key.independent===true,files,payload:p};
 };
 for(const [gate,required]of Object.entries(GATE_REQUIREMENTS)){
  if(gate==='legal_signoff' && ownerOriginal!==undefined){
   const prefix=expectedTarget.deployment_id+'/';
   const documentBound=ownerOriginal?.scope==='archive_document' &&
    ownerOriginal.service_id===expectedTarget.deployment_id && typeof ownerOriginal.reference==='string' &&
    /^[A-Za-z0-9][A-Za-z0-9_.:/-]{2,127}$/.test(ownerOriginal.reference) &&
    typeof ownerOriginal.target==='string' && ownerOriginal.target.startsWith(prefix) &&
    /^[a-f0-9]{40}$/.test(ownerOriginal.target.slice(prefix.length));
   const legacyCurrent=ownerOriginal && ownerOriginal.scope===undefined &&
    ownerOriginal.target===prefix+expectedTarget.source_commits.core &&
    now-ownerOriginal.verified_at<required.max_age_hours*3600000;
   const current=ownerOriginal && ownerOriginal.method==='signed_hard_copy' && (documentBound||legacyCurrent) &&
    Number.isSafeInteger(ownerOriginal.verified_at) && ownerOriginal.verified_at>0 && ownerOriginal.verified_at<=now &&
    typeof ownerOriginal.verification_id==='string' && ownerOriginal.verification_id.length>0 &&
    typeof ownerOriginal.decision_id==='string' && ownerOriginal.decision_id.length>0;
   result.gates[gate]=current?{status:'PASS',verified_at:new Date(ownerOriginal.verified_at).toISOString(),method:'signed_hard_copy'}:
    {status:'BLOCKED',errors:['OWNER_HARD_COPY_VERIFICATION_REQUIRED']};
   continue;
  }
  const entries=bundle.attestations.filter(x=>x?.payload?.gate===gate);const failures=[];
  for(const entry of entries){try{const verified=verifyOne(entry,required);
   if(gate==='wallet_external_operator'&&(verified.payload.classification!=='external_operator_conformance'||typeof verified.payload.external_operator_id!=='string'||!/^[-a-zA-Z0-9_]{1,128}$/.test(verified.payload.external_operator_id)||verified.payload.external_operator_id==='st-internal'||verified.payload.external_operator_id.startsWith('op_qualification_')))throw Error('REAL_EXTERNAL_OPERATOR_REQUIRED');
   if(['load_500','load_1000','soak'].includes(gate)&&verified.payload.classification!=='real_native_session_http_load')throw Error('REAL_NATIVE_LOAD_REQUIRED');
   if (gate === 'wallet_external_operator') {
    walletProofs.push(verified);
    if (!accepted.has(gate)) accepted.set(gate, verified);
    continue;
   }
   accepted.set(gate,verified);break;
  }catch(e){failures.push(String(e.message).slice(0,120));}}
  const verified=accepted.get(gate);result.gates[gate]=verified?{status:'PASS',reviewer_person_id:verified.person_id,key_id:verified.key_id,verified_at:verified.payload.verified_at,materials:verified.files.length}:{status:'BLOCKED',errors:failures.length?failures:['MISSING_SIGNED_ATTESTATION']};
 }
 const walletProof=accepted.get('wallet_external_operator')?.payload;
 const recoveryProof=accepted.get('restore_drill')?.payload;
 result.external_operator_id=walletProof?.external_operator_id || null;
 result.native_volume_restore=recoveryProof?.classification==='native_volume_restore' &&
  ['uno','mahjong','skygate'].every(engine=>recoveryProof.recovered_engine_commits?.[engine]===expectedTarget.source_commits[engine]);
 // The final release signatures cover the exact audit receipt for a physical original.
 // Only the server supplies ownerOriginal, from its live staff and audit records.
 const reviewed=reviewReceipt?.method==='reviewer_passkey' && reviewReceipt.expires>now &&
  reviewReceipt.reviewed_at<=now && reviewReceipt.target?.core===expectedTarget.source_commits.core &&
  reviewReceipt.target.service===expectedTarget.deployment_id &&
  ['uno','mahjong','skygate'].every(e=>reviewReceipt.target.engines[e]?.commit===expectedTarget.source_commits[e]);
 if(reviewed){
  for(const gate of ['backup_uno','backup_mahjong','backup_skygate','restore_drill'])
   result.gates[gate]={status:'PASS',method:'reviewer_passkey',verified_at:new Date(reviewReceipt.reviewed_at).toISOString()};
  result.native_volume_restore=true;
 }
 let evidenceSet=ownerOriginal===undefined ? bundle.attestations : {attestations:bundle.attestations,owner_legal_receipt:ownerOriginal};
 const engineering = new Set([...accepted.values()].filter(v=>v.role==='engineering_reviewer').map(v=>v.person_id));
 if(reviewed)engineering.add(reviewReceipt.person_ref);
 if(reviewed)evidenceSet={evidence:evidenceSet,recovery_review:reviewReceipt};
 const evidenceHash = digest(evidenceSet);
 const integrated = checkApprovals(bundle.release_approvals, 'go_live_', evidenceHash, verifyOne);
 const providerSet = {scope:'xdplay.provider.release.v1', target:expectedTarget,
  attestations:bundle.attestations.filter(entry=>entry?.payload?.gate !== 'wallet_external_operator'),
  owner_legal_receipt:ownerOriginal ?? null};
 if(reviewed)providerSet.recovery_review=reviewReceipt;
 const walletReviewed=walletReviewReceipt?.method==='wallet_reviewer_passkey' &&
  walletReviewReceipt.target?.core===expectedTarget.source_commits.core && walletReviewReceipt.target?.wallet===expectedTarget.source_commits.wallet &&
  walletReviewReceipt.target.service===expectedTarget.deployment_id && walletReviewReceipt.expires>now && walletReviewReceipt.at<=now;
 if(walletReviewed){
  providerSet.wallet_review=walletReviewReceipt;
  engineering.add(walletReviewReceipt.reviewer_person_id);
 }
 const providerHash = digest(providerSet);
 const provider = providerInboxReceipt ? inboxApprovals(providerInboxReceipt, providerHash, now) : checkApprovals(bundle.provider_release_approvals, 'provider_go_live_', providerHash, verifyOne);
 const providerGates = {...result.gates};
 delete providerGates.wallet_external_operator;
 if(walletReviewed)providerGates.wallet_reference={status:'PASS',method:'wallet_reviewer_passkey',verified_at:new Date(walletReviewReceipt.at).toISOString()};
 if (!result.native_volume_restore) providerGates.restore_drill = {status:'BLOCKED',errors:['NATIVE_VOLUME_RESTORE_REQUIRED']};
 if (!ownerOriginal || result.gates.legal_signoff.method !== 'signed_hard_copy') {
  providerGates.legal_signoff = {status:'BLOCKED',errors:['OWNER_HARD_COPY_VERIFICATION_REQUIRED']};
 }
 const independentFailure = {status:'BLOCKED',errors:['INDEPENDENT_REVIEWER_IS_IMPLEMENTER_OR_REQUESTER']};
 for (const [gate, proof] of accepted) {
  if (!GATE_REQUIREMENTS[gate].independent) continue;
  if (engineering.has(proof.person_id) || proof.person_id === integrated.requester_person_id) result.gates[gate] = independentFailure;
  if (gate !== 'wallet_external_operator' && (engineering.has(proof.person_id) || proof.person_id === provider.requester_person_id)) {
   providerGates[gate] = independentFailure;
  }
 }
 const independentWallets = walletProofs.filter(proof=>!engineering.has(proof.person_id) &&
  proof.person_id !== integrated.requester_person_id && proof.person_id !== provider.requester_person_id);
 result.operator_wallet_ids = [...new Set(independentWallets.map(proof=>proof.payload.external_operator_id))].sort();
 result.operator_wallet_profiles = independentWallets.map(proof=>proof.payload)
  .filter(p=>typeof p.wallet_profile_sha256 === 'string' && /^[a-f0-9]{64}$/.test(p.wallet_profile_sha256))
  .map(p=>({operator_id:p.external_operator_id,wallet_profile_sha256:p.wallet_profile_sha256}));
 result.provider_release = {gates:providerGates, evidence_set_sha256:providerHash, approvals:provider,
  ready:provider.errors.length === 0 && Object.values(providerGates).every(gate=>gate.status === 'PASS')};
 result.evidence_set_sha256 = evidenceHash;
 result.approval_errors = integrated.errors;
 result.approvals = {requester_person_id:integrated.requester_person_id, approver_person_id:integrated.approver_person_id};
 result.ready = Object.values(result.gates).every(g=>g.status==='PASS') && !integrated.errors.length && !result.errors.length;
 return result;
}
