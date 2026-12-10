import {randomUUID} from 'node:crypto';
import {canonicalJSON} from './release-evidence.mjs';
import {requireStaff} from './staff-policy.mjs';
import {fail,sha} from './security.mjs';
import {keyFor,reviewPasskeyOptions,confirmPasskeyDecision} from './staff-decision.mjs';

const cases=['seed_is_authenticated_and_idempotent','balance','debit_credit_exactly_once','insufficient_funds_persistently_rejected',
 'refund_exactly_once','idempotency_conflict_and_double_close_rejected','invalid_signature_replay_stale_environment_audience',
 'cross_operator_and_currency_mismatch','before_disconnect_recovery','after_disconnect_recovery','before_timeout_recovery','after_timeout_recovery',
 'pending_then_status_then_retry','network_partition_then_recovery','operator_rejection_is_durable',
 'process_restart_preserves_committed_receipts_and_replay','authoritative_ledger_reconciliation'];
const commit=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s);
const latest=core=>core.get('SELECT * FROM wallet_reference_reviews ORDER BY rowid DESC LIMIT 1');
const account=(core,id)=>core.get('SELECT id,username,status,role,auth_version,person_ref,totp_secret_box FROM staff_users WHERE id=?',id);
const active=(user,role)=>user?.status==='active' && user.role===role && !!user.totp_secret_box;
const week=7*86400000;
export async function walletReviewTarget(core){
 if(core.deploymentIdentity.environment!=='production'||!core.isolation.ok||!core.env.XDPLAY_WALLET_QA_RUNNER_ID||!commit(core.env.RAILWAY_GIT_COMMIT_SHA)||!core.env.RAILWAY_DEPLOYMENT_ID)return null;
 try{
  const manifest=JSON.parse(core.env.CORE_ISOLATION_MANIFEST_JSON),prod=manifest.environments.find(x=>x.environment==='production'),qa=manifest.environments.find(x=>x.environment==='preproduction');
  const origin=new URL(prod.origins.wallet);
  if(origin.protocol!=='https:'||origin.origin!==core.env.CORE_ALLOWED_WALLET_ORIGINS?.replace(/\/$/,''))return null;
  const response=await fetch(new URL('/health',origin),{redirect:'error',signal:AbortSignal.timeout(4500)});
  if(!response.ok)return null;
  const v=await response.json();
  if(v.ok!==true||!['xdplay-reference-wallet','softtech-reference-wallet'].includes(v.service)||!commit(v.source_commit)||
     v.identity?.environment!=='production'||v.identity.deployment_id!==prod.services.wallet||v.identity.core_audience!==core.deploymentIdentity.deployment_id)return null;
  return {service:core.deploymentIdentity.deployment_id,core:core.env.RAILWAY_GIT_COMMIT_SHA,rollout:core.env.RAILWAY_DEPLOYMENT_ID,
   qa_runner:core.env.XDPLAY_WALLET_QA_RUNNER_ID,wallet:v.source_commit,qa_wallet:qa.services.wallet,qa_core:qa.services.core};
 }catch{return null;}
}
function normalizeReport(report){
 if(!report?.runner?.source_snapshot || !Array.isArray(report.cases))return report;
 const restart=report.cases.find(c=>c.name==='process_restart_preserves_committed_receipts_and_replay')?.restart;
 const ledger=report.cases.find(c=>c.name==='authoritative_ledger_reconciliation')?.reconciliation;
 if(!restart||!ledger)return null;
 return {schema_version:report.schema_version,classification:report.classification,environment:report.environment,
  external_operator_certified:report.external_operator_certified,run_id:report.run_id,started_at:report.started_at,finished_at:report.finished_at,status:report.status,
  runner:{source_commit:report.runner.source_commit,deployment_id:report.runner.deployment_id,location:report.runner.location,step_id:report.runner.step_id,
   wallet:report.runner.source_snapshot.wallet,core:report.runner.source_snapshot.core},
  cases:report.cases.map(c=>({name:c.name,status:c.status})),restart,
  ledger:{status:ledger.status,accounts:ledger.accounts,transactions:ledger.transactions,ledger_entries:ledger.ledger_entries,errors:ledger.errors?.length}};
}
export function inspectWalletReview(r,target,now){
 const invalid=()=>fail(422,'DEPLOYED_WALLET_CONFORMANCE_REPORT_REQUIRED');
 const a=r?.runner,w=a?.wallet,c=a?.core,restart=r?.restart,ledger=r?.ledger;
 if(!target||r?.schema_version!==1||r.environment!=='preproduction'||r.classification!=='internal_reference_wallet_conformance'||
   r.status!=='PASS'||r.external_operator_certified!==false||typeof r.run_id!=='string'||!r.run_id.endsWith('-wallet-conformance')||
   a?.step_id!=='wallet-conformance'||a.location!=='dedicated_preproduction_service'||!commit(a.source_commit)||!target.qa_runner||a.deployment_id!==target.qa_runner||
   w?.environment!=='preproduction'||w.deployment_id!==target.qa_wallet||w.source_commit!==target.wallet||
   c?.environment!=='preproduction'||c.deployment_id!==target.qa_core||!commit(c.source_commit)||
   restart?.source_commit!==target.wallet||restart.deployment_id!==target.qa_wallet||
   !restart.process_boot_id_before||restart.process_boot_id_before!==w.process_boot_id||!restart.process_boot_id_after||
   restart.process_boot_id_before===restart.process_boot_id_after||ledger?.status!=='matched'||ledger.errors!==0||
   ![ledger.transactions,ledger.ledger_entries,ledger.accounts].every(x=>Number.isSafeInteger(x)&&x>0))invalid();
 if(!Array.isArray(r.cases)||r.cases.length!==cases.length||!cases.every(n=>r.cases.some(item=>item?.name===n&&item.status==='PASS')))invalid();
 const times=[r.started_at,restart.requested_at,restart.observed_at,r.finished_at].map(s=>Date.parse(s));
 if(!times.every(Number.isFinite)||times.some((t,i)=>t>now||i&&t<times[i-1])||times[3]+week<=now)invalid();
 return times[3]+week;
}
function current(core,row,target){
 if(!row||!target||row.target!==canonicalJSON(target)||row.expires<=core.clock())return false;
 const maker=account(core,row.requester),checker=account(core,row.reviewer);
 return active(maker,'owner')&&active(checker,'auditor')&&maker.person_ref!==checker.person_ref&&
  maker.auth_version===row.requester_version&&checker.auth_version===row.reviewer_version;
}
export function walletReceipt(core,target){
 const row=latest(core);if(!row?.decision||!current(core,row,target))return null;
 const d=JSON.parse(row.decision);if(d.action!=='approve')return null;
 return {method:'wallet_reviewer_passkey',id:row.id,target,reviewer_person_id:account(core,row.reviewer).person_ref,digest:row.digest,at:d.at,expires:row.expires};
}
export function walletReviewInbox(core,session,target){
 const s=requireStaff(core,session,'self:manage',{fresh:false}),owner=s.staff_role==='owner',row=latest(core);
 const view={owner,available:!!target,review:null};
 if(owner)view.reviewers=core.all("SELECT id,username FROM staff_users WHERE status='active' AND role='auditor' AND totp_secret_box IS NOT NULL ORDER BY username");
 if(row&&(owner||row.reviewer===s.staff_id)){
  view.review={id:row.id,digest:row.digest,current:current(core,row,target),registered:!!keyFor(core,s),canDecide:s.staff_id===row.reviewer&&!row.decision,
   status:row.decision?JSON.parse(row.decision).action:'pending',reviewer:account(core,row.reviewer).username,report:JSON.parse(row.report),target:JSON.parse(row.target)};
 }
 return view;
}
export function assignWalletReview(core,session,data,target){
 const s=requireStaff(core,session,'staff:manage'),r=account(core,String(data.reviewer));
 if(!active(r,'auditor')||r.person_ref===s.person_ref)fail(422,'INDEPENDENT_TECHNICAL_REVIEWER_REQUIRED');
 const normalized=normalizeReport(data.report),expires=inspectWalletReview(normalized,target,core.clock()),id=randomUUID(),report=canonicalJSON(normalized);
 if(report.length>32768)fail(422,'WALLET_REPORT_TOO_LARGE');
 const digest=sha(canonicalJSON({id,target,requester:s.staff_id,reviewer:r.id,report:normalized}));
 return core.transaction(()=>{
  if((latest(core)?.id??null)!==data.previous)fail(409,'REVIEW_CHANGED');
  core.run('INSERT INTO wallet_reference_reviews(id,target,requester,reviewer,requester_version,reviewer_version,report,digest,expires,created) VALUES(?,?,?,?,?,?,?,?,?,?)',
   id,canonicalJSON(target),s.staff_id,r.id,s.auth_version,r.auth_version,report,digest,expires,core.clock());
  core.audit('staff:'+s.staff_id,'wallet.review_requested',id,{reviewer:r.id,digest});return {id};
 });
}
function context(core,session,data,target){
 const s=requireStaff(core,session,'self:manage'),row=latest(core);
 if(!row||s.staff_role!=='auditor'||s.staff_id!==row.reviewer)fail(403,'ASSIGNED_REVIEWER_REQUIRED');
 if(row.id!==data.id||row.digest!==data.digest||row.decision||!['register','approve','retest'].includes(data.action))fail(409,'REVIEW_CHANGED');
 if(data.action==='approve'&&!current(core,row,target))fail(409,'FRESH_WALLET_EVIDENCE_REQUIRED');
 const key=keyFor(core,s);if((data.action==='register')===!!key)fail(409,key?'PASSKEY_ALREADY_REGISTERED':'PASSKEY_REQUIRED');
 return {s,row,key,digest:row.digest};
}
function record(core,now,data,ch){
 core.run('UPDATE wallet_reference_reviews SET decision=? WHERE id=?',JSON.stringify({at:core.clock(),action:data.action,challenge:ch.challenge,response:data.response}),now.row.id);
}
const flow=evidence=>({scope:'wallet',context,record,evidence});
export const walletOptions=(core,session,data)=>reviewPasskeyOptions(core,session,data,flow(()=>walletReviewTarget(core)));
export const walletConfirm=(core,session,data)=>confirmPasskeyDecision(core,session,data,flow(()=>walletReviewTarget(core)));
