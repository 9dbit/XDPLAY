import {createPublicKey,randomUUID,verify} from 'node:crypto';
import {attestationBytes,canonicalJSON,GATE_REQUIREMENTS,verifyEvidenceBundle} from './release-evidence.mjs';
import {requireStaff} from './staff-policy.mjs';
import {keyFor,reviewPasskeyOptions,confirmPasskeyDecision} from './staff-decision.mjs';
import {fail,sha} from './security.mjs';
import {recoveryTarget} from './recovery-review.mjs';
import {walletReviewTarget} from './wallet-reference-review.mjs';

const existing = new Set(['backup_uno','backup_mahjong','backup_skygate','restore_drill','wallet_reference','legal_signoff','wallet_external_operator']);
export const technicalGates = Object.keys(GATE_REQUIREMENTS).filter(gate=>!existing.has(gate));
const byStaff=(core,id)=>core.get('SELECT id,username,role,person_ref,status,auth_version,totp_secret_box FROM staff_users WHERE id=?',id);
const active=(p)=>p?.status==='active' && !!p.totp_secret_box;
const allowedReviewer=(p,gate)=>active(p) && (p.role==='auditor' || (p.role==='owner' && GATE_REQUIREMENTS[gate].role!=='engineering_reviewer'));
const latest=(core,rollout,gate)=>core.get('SELECT * FROM provider_technical_reviews WHERE rollout=? AND gate=? ORDER BY rowid DESC LIMIT 1',rollout,gate);
export function technicalTarget(core,wallet){
 const engines=recoveryTarget(core);
 if(!wallet||!engines||wallet.rollout!==engines.deployment||wallet.core!==engines.core||wallet.service!==engines.service)return null;
 return {environment:'production',deployment_id:engines.service,source_commits:{core:engines.core,wallet:wallet.wallet,
  ...Object.fromEntries(Object.entries(engines.engines).map(([k,v])=>[k,v.commit]))}};
}
function validateReport(gate,files,target,at){
 if(!['load_500','load_1000','soak','network_restart'].includes(gate)){
  const primary=files.map(f=>{try{return {file:f.name,record:JSON.parse(f.content)};}catch{return null;}}).find(x=>x?.record?.classification==='provider_gate_observation');
  const record=primary?.record;
  if(record?.status!=='PASS'||record.gate!==gate||canonicalJSON(record.target??null)!==canonicalJSON(target)||
     Date.parse(record.observed_at)!==at||typeof record.finding!=='string'||record.finding.trim().length<12||
     !Array.isArray(record.evidence)||!record.evidence.length||
     !record.evidence.every(e=>e&&files.some(f=>f.name===e.name&&sha(f.content)===e.sha256&&f.name!==primary.file)))fail(422,'TARGET_BOUND_OBSERVATION_REQUIRED');
  return;
 }
 const r=files.map(f=>{try{return JSON.parse(f.content);}catch{return null;}}).find(x=>x?.classification===(gate==='network_restart'?'real_native_session_network_restart':'real_native_session_http_load'));
 if(!r||r.environment!=='preproduction'||!['PASS','PARTIAL'].includes(r.status))fail(422,'PASSING_NATIVE_REPORT_REQUIRED');
 if(Object.entries(target.source_commits).some(([k,v])=>r.runner?.source_snapshot?.[k]?.source_commit!==v||r.runner.source_snapshot[k].environment!=='preproduction')||
    Date.parse(r.finished_at)!==at||!(Date.parse(r.started_at)<=at))fail(422,'RUN_TARGET_OR_TIME_MISMATCH');
 if(gate==='network_restart'){
  if(r.status!=='PASS'||r.cases?.length!==12||!r.cases.every(c=>c.status==='PASS')||new Set(r.cases.map(c=>c.name)).size!==12)fail(422,'NETWORK_RESTART_CASES_REQUIRED');
 }else{
  const n=gate==='load_1000'?1000:gate==='load_500'?500:r.requested_concurrent_sessions;
  const measurements=files.map(f=>{try{return JSON.parse(f.content);}catch{return null;}}).find(m=>m?.classification==='qualification_platform_metrics');
  const resourcePass=r.gates?.server_resource_ceilings===true || (r.gates?.server_resource_ceilings===null &&
   measurements?.run_id===r.run_id && measurements?.source_report_sha256===sha(files.find(f=>{try{return JSON.parse(f.content)?.classification==='real_native_session_http_load';}catch{return false;}}).content) &&
   measurements?.status==='PASS' && Date.parse(measurements.from)<=Date.parse(r.started_at) && Date.parse(measurements.to)>=at &&
   Object.values(r.runner.source_snapshot).every(s=>measurements.services?.some(m=>m.deployment_id===s.deployment_id&&
    Number.isFinite(m.peak_cpu)&&m.peak_cpu>=0&&Number.isFinite(m.cpu_limit)&&m.cpu_limit>0&&m.peak_cpu<=m.cpu_limit&&
    Number.isFinite(m.peak_memory_bytes)&&m.peak_memory_bytes>0&&Number.isFinite(m.memory_limit_bytes)&&m.peak_memory_bytes<=m.memory_limit_bytes)));
  if(![500,1000].includes(n)||r.requested_concurrent_sessions!==n||r.active_sessions_at_barrier!==n||r.sessions_with_completed_rounds!==n||r.reconciliation?.status!=='PASS'||
     !resourcePass||!['concurrent_sessions','all_sessions_played','no_round_failures','exactly_once_reconciliation','duplicate_native_results','request_error_rate','round_latency'].every(k=>r.gates?.[k]===true)||
     (gate==='soak'&&!(r.duration_target_seconds===3600&&r.actual_execution_seconds>=3600&&Date.parse(r.play_finished_at)<=at&&Date.parse(r.play_finished_at)-Date.parse(r.barrier_at)>=3600000&&r.gates.soak_duration===true)))fail(422,'NATIVE_CAPACITY_OR_DURATION_UNVERIFIED');
 }
}
export function assembleReview(data,target,now){
 const {gate,files,observed_at}=data,at=Date.parse(observed_at);
 if(!technicalGates.includes(gate)||!Array.isArray(files)||!files.length||files.length>16)fail(422,'TECHNICAL_EVIDENCE_REQUIRED');
 const expires=at+GATE_REQUIREMENTS[gate].max_age_hours*3600000;
 if(!Number.isSafeInteger(at)||at>now||expires<=now)fail(422,'STALE_EVIDENCE');
 if(!target||canonicalJSON(data.target??null)!==canonicalJSON(target))fail(409,'RELEASE_TARGET_MISMATCH');
 const names=new Set(),materials={};
 for(const f of files){
  if(!f||typeof f.name!=='string'||!/^[-A-Za-z0-9_][-.A-Za-z0-9_]{0,90}\.(json|txt|md|log|tap|csv)$/.test(f.name)||names.has(f.name)||
    typeof f.content!=='string'||!f.content.trim())fail(422,'INVALID_REVIEW_FILE');
  names.add(f.name);
  const bytes=Buffer.from(f.content),checksum=sha(bytes),path='materials/'+checksum+'/'+f.name;
  materials[path]=f.content;
 }
 validateReport(gate,files,target,at);
 const payload={schema_version:1,gate,status:'PASS',target,verified_at:new Date(at).toISOString(),expires_at:new Date(expires).toISOString(),
  materials:Object.entries(materials).map(([path,v])=>({path,sha256:sha(v),size_bytes:Buffer.byteLength(v)}))};
 if(['load_500','load_1000','soak'].includes(gate))payload.classification='real_native_session_http_load';
 return {payload,materials,expires};
}
export function assignTechnical(core,session,data,target){
 const owner=requireStaff(core,session,'staff:manage'),reviewer=byStaff(core,String(data.reviewer));
 const {payload,materials,expires}=assembleReview(data,target,core.clock());
 if(GATE_REQUIREMENTS[data.gate].independent && data.independentReviewer!==true)fail(422,'OWNER_INDEPENDENCE_CONFIRMATION_REQUIRED');
 if(!allowedReviewer(reviewer,data.gate))fail(422,'REVIEWER_ROLE_DENIED');
 const rollout=core.env.RAILWAY_DEPLOYMENT_ID;
 return core.transaction(()=>{
  if((latest(core,rollout,data.gate)?.id??null)!==data.previous)fail(409,'REVIEW_CHANGED');
  const id=randomUUID();
  core.run('INSERT INTO provider_technical_reviews VALUES(?,?,?,?,?,?,?,?,?,?,NULL,?)',id,data.gate,owner.staff_id,owner.auth_version,reviewer.id,reviewer.auth_version,rollout,canonicalJSON(payload),canonicalJSON(materials),expires,core.clock());
  core.audit('staff:'+owner.staff_id,'technical.assigned',id,{gate:data.gate,reviewer:reviewer.id,material_digest:sha(canonicalJSON(payload))});
  return {id};
 });
}
function current(core,row,target){
 if(!row||!target||row.rollout!==core.env.RAILWAY_DEPLOYMENT_ID||row.expires<=core.clock())return false;
 const reviewer=byStaff(core,row.reviewer),owner=byStaff(core,row.owner);
 return allowedReviewer(reviewer,row.gate)&&reviewer.auth_version===row.reviewer_version&&active(owner)&&owner.role==='owner'&&
  owner.auth_version===row.owner_version&&canonicalJSON(JSON.parse(row.payload).target)===canonicalJSON(target);
}
export function technicalInbox(core,session,target){
 const s=requireStaff(core,session,'self:manage',{fresh:false}),owner=s.staff_role==='owner';
 const rows=technicalGates.map(g=>latest(core,core.env.RAILWAY_DEPLOYMENT_ID||'',g)).filter(r=>r&&(owner||r.reviewer===s.staff_id));
 return {owner,target,gates:technicalGates,registered:!!keyFor(core,s),reviewers:owner?core.all("SELECT id,username,role FROM staff_users WHERE status='active' AND totp_secret_box IS NOT NULL AND role IN ('auditor','owner') ORDER BY username"):[],
  rows:rows.map(r=>({id:r.id,gate:r.gate,reviewer:byStaff(core,r.reviewer)?.username,mine:r.reviewer===s.staff_id,current:current(core,r,target),payload:JSON.parse(r.payload),materials:JSON.parse(r.materials),decision:r.decision?JSON.parse(r.decision).action:null}))};
}
function context(core,session,data,target){
 const s=requireStaff(core,session,'self:manage'),row=core.get('SELECT * FROM provider_technical_reviews WHERE id=?',String(data.id));
 if(!row||row.reviewer!==s.staff_id)fail(403,'ASSIGNED_REVIEWER_REQUIRED');
 if(row.decision||row.id!==latest(core,row.rollout,row.gate)?.id||row.rollout!==core.env.RAILWAY_DEPLOYMENT_ID||!allowedReviewer(byStaff(core,s.staff_id),row.gate)||s.auth_version!==row.reviewer_version)fail(409,'REVIEW_CHANGED');
 const key=keyFor(core,s);
 if(data.action==='register'){
  if(key)fail(409,'PASSKEY_ALREADY_REGISTERED');
  return {s,key,row,digest:sha(row.payload)};
 }
 if(!key||!current(core,row,target)||!['approve','retest'].includes(data.action))fail(409,'CURRENT_REVIEW_REQUIRED');
 if(data.action==='retest')return {s,key,row,digest:sha(row.payload)};
 if(data.reviewed!==true||GATE_REQUIREMENTS[row.gate].independent&&data.independent!==true)fail(422,'REVIEW_CONFIRMATION_REQUIRED');
 if(typeof data.spki!=='string'||!/^[a-zA-Z0-9_-]{59}$/.test(data.spki)||typeof data.signature!=='string'||!/^[a-zA-Z0-9_-]{86}$/.test(data.signature))fail(422,'INVALID_REVIEW_SIGNATURE');
 let pub;
 try{pub=createPublicKey({key:Buffer.from(data.spki,'base64url'),format:'der',type:'spki'});}catch{fail(422,'INVALID_REVIEW_KEY');}
 const payload=JSON.parse(row.payload);
 if(pub.asymmetricKeyType!=='ed25519'||!verify(null,attestationBytes(payload),pub,Buffer.from(data.signature,'base64url')))fail(422,'INVALID_REVIEW_SIGNATURE');
 const keyId=sha(Buffer.from(data.spki,'base64url'));
 const digest=sha(canonicalJSON({scope:'xdplay.technical.v1',id:row.id,rollout:row.rollout,reviewer:s.staff_id,key_id:keyId,credential_id:key.id,payload,signature:data.signature,independent:data.independent===true}));
 return {s,key,row,digest,keyId,pem:pub.export({format:'pem',type:'spki'})};
}
function record(core,now,data,ch){
 const {s,key,row}=now;
 const decision={action:data.action,at:core.clock(),digest:ch.digest,challenge:ch.challenge,response:data.response,credential:key.id};
 if(data.action==='approve')Object.assign(decision,{person:s.person_ref,independent:data.independent===true,key_id:now.keyId,pem:now.pem,signature:data.signature});
 core.run('UPDATE provider_technical_reviews SET decision=? WHERE id=? AND decision IS NULL',canonicalJSON(decision),row.id);
}
const flow=core=>({scope:'technical',bindChallenge:true,evidence:async()=>technicalTarget(core,await walletReviewTarget(core)),context,record});
export const technicalOptions=(core,s,d)=>reviewPasskeyOptions(core,s,d,flow(core));
export const technicalConfirm=(core,s,d)=>confirmPasskeyDecision(core,s,d,flow(core));

export function technicalPacket(core,target){
 const keys=[],attestations=[],materials=Object.create(null),endorsements=[];
 for(const gate of technicalGates){
  const row=latest(core,core.env.RAILWAY_DEPLOYMENT_ID||'',gate);
  if(!current(core,row,target)||!row.decision)continue;
  const d=JSON.parse(row.decision);
  if(d.action!=='approve')continue;
  const passkey=core.get('SELECT public_key FROM review_passkeys WHERE id=? AND staff=? AND auth_version=?',d.credential,row.reviewer,row.reviewer_version);
  if(!passkey||d.person!==byStaff(core,row.reviewer).person_ref)continue;
  keys.push({key_id:d.key_id,public_key_pem:d.pem,person_id:d.person,roles:[GATE_REQUIREMENTS[gate].role],identity_type:'human',independent:d.independent,verified_at:new Date(d.at).toISOString(),expires_at:new Date(row.expires).toISOString()});
  attestations.push({key_id:d.key_id,payload:JSON.parse(row.payload),signature:d.signature});
  Object.assign(materials,JSON.parse(row.materials));
  endorsements.push({request_id:row.id,rollout:row.rollout,reviewer:row.reviewer,owner:row.owner,digest:d.digest,challenge:d.challenge,credential_public_key_cose:passkey.public_key,response:d.response});
 }
 return {registry:{schema_version:1,keys},bundle:{schema_version:1,target,attestations},materials,endorsements};
}
export function technicalProvider(core,target,receipts){
 const packet=technicalPacket(core,target);
 if(!target||!packet.registry.keys.length)return null;
 const report=verifyEvidenceBundle(packet.bundle,{registry:packet.registry,expectedTarget:target,inboxMaterials:packet.materials,now:core.clock(),...receipts});
 return report.provider_release;
}
