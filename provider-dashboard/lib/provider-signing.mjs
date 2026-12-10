import {randomUUID} from 'node:crypto';
import {requireStaff,STAFF_ROLES} from './staff-policy.mjs';
import {fail,sha} from './security.mjs';
import {keyFor,reviewPasskeyOptions,confirmPasskeyDecision} from './staff-decision.mjs';

const latest = core => core.get('SELECT * FROM provider_signing_requests ORDER BY rowid DESC LIMIT 1');
const staff = (core,id) => core.get('SELECT * FROM staff_users WHERE id=?',id);
function target(core){
 const {environment,deployment_id}=core.deploymentIdentity;
 const revision=core.env.RAILWAY_GIT_COMMIT_SHA, rollout=core.env.RAILWAY_DEPLOYMENT_ID;
 if(environment!=='production'||!deployment_id||!rollout||!/^[a-f0-9]{40}$/.test(revision||''))return null;
 return JSON.stringify([deployment_id,revision,rollout]);
}
function eligible(person,permission){
 return person?.status==='active' && !!person.totp_secret_box && STAFF_ROLES[person.role]?.includes(permission);
}
function participants(core,row){
 const maker=staff(core,row.requester),checker=staff(core,row.approver);
 const valid=eligible(maker,'release:request')&&eligible(checker,'release:approve')&&
  maker.auth_version===row.requester_version&&checker.auth_version===row.approver_version&&maker.id!==checker.id&&maker.person_ref!==checker.person_ref;
 return {maker,checker,valid:!!valid && !!target(core) && row.target===target(core)};
}
export function assignProviderSigners(core,session,data){
 const owner=requireStaff(core,session,'staff:manage'),pin=target(core);
 if(!pin)fail(409,'PRODUCTION_RELEASE_REQUIRED');
 return core.transaction(()=>{
  const old=latest(core);
  if((old?.id??null)!==data.previous)fail(409,'REVIEW_CHANGED');
  const maker=staff(core,String(data.requester)),checker=staff(core,String(data.approver));
  if(!eligible(maker,'release:request')||!eligible(checker,'release:approve')||maker.person_ref===checker.person_ref||maker.id===checker.id)
   fail(422,'INDEPENDENT_RELEASE_SIGNERS_REQUIRED');
  const id=randomUUID();
  core.run('INSERT INTO provider_signing_requests(id,target,requester,approver,requester_version,approver_version,created) VALUES(?,?,?,?,?,?,?)',
   id,pin,maker.id,checker.id,maker.auth_version,checker.auth_version,core.clock());
  core.audit('staff:'+owner.staff_id,'provider.release_signers_assigned',id,{requester:maker.id,approver:checker.id,previous:old?.id??null});
  return {id};
 });
}
export function providerSigningReceipt(core){
 const row=latest(core);
 if(!row)return null;
 const {maker,checker,valid}=participants(core,row);
 // The verifier receives these fields from Core's database only. Never deserialize an inbox receipt from an uploaded bundle.
 const summarize=json=>{if(!json)return null;const {digest,at,prior}=JSON.parse(json);return {digest,at,prior};};
 return {id:row.id,current:valid,requester:maker?.person_ref,approver:checker?.person_ref,
  request:summarize(row.request_json),approval:summarize(row.approval_json)};
}
export function providerInbox(core,session,evidence){
 const s=requireStaff(core,session,'self:manage',{fresh:false}),owner=s.staff_role==='owner',row=latest(core);
 const view={owner,available:!!target(core),review:null};
 if(owner)view.staff=core.all("SELECT id,username,role FROM staff_users WHERE status='active' AND totp_secret_box IS NOT NULL ORDER BY username")
  .map(p=>({id:p.id,username:p.username,canRequest:STAFF_ROLES[p.role].includes('release:request'),canApprove:STAFF_ROLES[p.role].includes('release:approve')}));
 if(!row||(!owner&&![row.requester,row.approver].includes(s.staff_id)))return view;
 const {maker,checker,valid}=participants(core,row),receipt=providerSigningReceipt(core);
 const action=s.staff_id===row.requester?'request':s.staff_id===row.approver?'approve':null;
 const digest=evidence?.evidence_set_sha256??null,pending=evidence?.pending??null;
 const requestCurrent=!!digest&&receipt.request?.digest===digest&&receipt.request.at<=core.clock()&&core.clock()-receipt.request.at<86400000;
 view.review={id:row.id,requester:maker.username,approver:checker.username,action,current:valid,
  registered:!!keyFor(core,s),target:JSON.parse(row.target),digest,pending,
  requested:valid && requestCurrent,approved:valid && evidence?.ready===true && !!receipt.approval,
  canSign:!!(valid && digest && pending?.length===0 && (action==='request'?!row.request_json:action==='approve'&&requestCurrent&&!row.approval_json)),
  restartRequired:!!row.request_json&&(!requestCurrent||!valid)};
 return view;
}
function context(core,session,data,evidence){
 const s=requireStaff(core,session,'self:manage'),row=latest(core);
 if(!row||row.id!==data.id||!participants(core,row).valid)fail(409,'REVIEW_CHANGED');
 const action=s.staff_id===row.requester?'request':s.staff_id===row.approver?'approve':null;
 if(!action)fail(403,'ASSIGNED_SIGNER_REQUIRED');
 requireStaff(core,session,'release:'+action);
 const key=keyFor(core,s);
 if(data.action==='register'){
  if(key)fail(409,'PASSKEY_ALREADY_REGISTERED');
  return {s,row,key,digest:sha(row.target)};
 }
 if(data.action!==action)fail(403,'ASSIGNED_SIGNER_REQUIRED');
 if(!key)fail(409,'PASSKEY_REQUIRED');
 const view=providerInbox(core,session,evidence).review;
 if(!view.canSign||!view.digest||view.digest!==data.digest)fail(409,'CURRENT_RELEASE_EVIDENCE_REQUIRED');
 return {s,row,key,digest:view.digest};
}
function record(core,now,data,ch){
 const request=now.row.request_json?JSON.parse(now.row.request_json):null;
 const decision={digest:ch.digest,at:core.clock(),prior:data.action==='approve'?request.at:null,challenge:ch.challenge,response:data.response};
 const column=data.action==='request'?'request_json':'approval_json';
 core.run('UPDATE provider_signing_requests SET '+column+'=? WHERE id=?',JSON.stringify(decision),data.id);
}
const providerFlow=evidence=>({scope:'provider',evidence,context,record});
export const providerOptions=(core,session,data,readEvidence)=>reviewPasskeyOptions(core,session,data,providerFlow(readEvidence));
export const confirmProvider=(core,session,data,readEvidence)=>confirmPasskeyDecision(core,session,data,providerFlow(readEvidence));
