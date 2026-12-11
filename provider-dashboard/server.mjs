import {assignTechnical,technicalOptions,technicalConfirm,technicalInbox,technicalTarget,technicalPacket,technicalProvider} from './lib/technical-review.mjs';
import {providerActivationTarget} from './lib/provider-activation.mjs';
import {walletReceipt,walletReviewTarget,walletReviewInbox,assignWalletReview,walletOptions,walletConfirm} from './lib/wallet-reference-review.mjs';
import {assignProviderSigners,providerInbox,providerSigningReceipt,providerOptions,confirmProvider} from './lib/provider-signing.mjs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {assignReview,finishReview,recoveryInbox,recoveryReceipt,reviewOptions} from './lib/recovery-review.mjs';
import {Core} from './lib/core.mjs';
import {startOffsiteBackup} from './lib/offsite-backup.mjs';
import {backupReadiness} from './lib/backup-readiness.mjs';
import {Fault,fail,random,sha,equal,json} from './lib/security.mjs';
import {spec,developerHTML,signingExample} from './lib/docs.mjs';
import {certifiedWalletProfiles} from './lib/release-evidence.mjs';
import {releaseMaterialsReader} from './lib/release-materials.mjs';
import {ownerLegalStatus, recordOwnerLegal} from './lib/owner-legal.mjs';
import {StaffAuth} from './lib/staff-auth.mjs';
import {requireStaff} from './lib/staff-policy.mjs';
import {bootstrapQualification} from './lib/qualification-bootstrap.mjs';
const env=process.env,port=Number(env.PORT||8080),root=resolve(import.meta.dirname,'public');
// Both the standalone panel and the branded console already serve this static entry point.
const staffScript = Buffer.concat([
 await readFile(resolve(root, 'staff.js')),
 Buffer.from('\n;\n'),
 await readFile(resolve(root, 'vendor/qrcode.js')), Buffer.from('\n;\n'), await readFile(resolve(root,'review-inbox.js'))
]);
if((env.PANEL_ADMIN_PASSWORD||'').length<16||(env.PANEL_AUDITOR_PASSWORD||'').length<16)throw Error('Admin and auditor passwords must be configured');
export const core=new Core({env});
const staff=new StaffAuth(core);
const fileMaterials=releaseMaterialsReader(core);
async function releaseMaterials(options){
 const receipt=await fileMaterials(options);
 if(receipt.provider_ready || !core.get('SELECT 1 FROM provider_technical_reviews WHERE rollout=? LIMIT 1',env.RAILWAY_DEPLOYMENT_ID||''))return receipt;
 const target=technicalTarget(core,await walletReviewTarget(core));
 const provider=technicalProvider(core,target,options);
 if(!provider)return receipt;
 return {...receipt,provider_ready:provider.ready,owner_review:{...receipt.owner_review,target,method:'staff_technical_inbox',required:Object.keys(provider.gates).length,provider:{ready:provider.ready,evidence_set_sha256:provider.evidence_set_sha256,
  pending:Object.keys(provider.gates).filter(g=>provider.gates[g].status!=='PASS'),errors:provider.approvals.errors},
  gates:Object.entries(provider.gates).map(([name,g])=>({name,status:g.status,reasons:g.errors||[]})),errors:receipt.owner_review?.errors||[]}};
}
async function activeWalletReview(){
 if(!core.get("SELECT 1 FROM wallet_reference_reviews WHERE decision IS NOT NULL LIMIT 1"))return {target:null,receipt:null};
 const target=await walletReviewTarget(core);
 return {target,receipt:walletReceipt(core,target)};
}
async function currentProviderEvidence(){
 const ownerOriginal=ownerLegalStatus(core).signed_original || null, reviewReceipt=recoveryReceipt(core), providerInboxReceipt=providerSigningReceipt(core);
 const wallet=await activeWalletReview();
 const receipt=await releaseMaterials({fresh:true,ownerOriginal,reviewReceipt,providerInboxReceipt,walletReviewReceipt:wallet.receipt});
 if((walletReceipt(core,wallet.target)?.id??null)!==(wallet.receipt?.id??null))fail(409,'REVIEW_CHANGED');
 if((recoveryReceipt(core)?.review_id||null)!==(reviewReceipt?.review_id||null)||
    (ownerLegalStatus(core).signed_original?.verification_id||null)!==(ownerOriginal?.verification_id||null)||
    JSON.stringify(providerInboxReceipt)!==JSON.stringify(providerSigningReceipt(core)))fail(409,'REVIEW_CHANGED');
 return receipt.owner_review?.provider??null;
}
async function providerReleaseState(){
 const owner_legal=ownerLegalStatus(core);
 const reviewReceipt=recoveryReceipt(core);
 const providerInboxReceipt=providerSigningReceipt(core),wallet=await activeWalletReview();
 const receipt=await releaseMaterials({fresh:true,walletReviewReceipt:wallet.receipt,providerInboxReceipt,reviewReceipt,ownerOriginal:owner_legal.signed_original || null});
 if((walletReceipt(core,wallet.target)?.id??null)!==(wallet.receipt?.id??null) || JSON.stringify(providerInboxReceipt)!==JSON.stringify(providerSigningReceipt(core)) || (recoveryReceipt(core)?.review_id || null)!==(reviewReceipt?.review_id || null))fail(409,'REVIEW_CHANGED');
 const currentLegal=ownerLegalStatus(core);
 if(currentLegal.decision_id!==owner_legal.decision_id || currentLegal.signed_original?.verification_id!==owner_legal.signed_original?.verification_id)fail(409,'LEGAL_DECISION_CHANGED');
 const evidence={status:receipt.status,wallet:receipt.wallet,recovery:receipt.recovery || Boolean(reviewReceipt),legal:Boolean(owner_legal.signed_original),complete:receipt.complete,verified_at:receipt.verified_at};
 const provider_checks={
   backup_verified:backupReadiness(backupState,{env}).ok,environment_isolation:core.isolation.ok,
   engine_volume_recovery:evidence.recovery,mfa_enabled:staff.readiness().distinct_approvers_available,
   legal_approval:owner_legal.approved,signed_legal_review:Boolean(owner_legal.signed_original),
   wallet_reference_verified:Boolean(wallet.receipt)||receipt.provider_wallet_reference === true
 };
 const target=providerActivationTarget({
  environment:core.deploymentIdentity.environment, deployment:core.deploymentIdentity.deployment_id,
  rollout:env.RAILWAY_DEPLOYMENT_ID, revision:env.RAILWAY_GIT_COMMIT_SHA,
  checks:provider_checks, receipt, legal:owner_legal, signers:providerInboxReceipt
 });
 const active=Boolean(target) && core.get("SELECT value FROM meta WHERE key='active_provider_release'")?.value===target;
 return {owner_legal,receipt,evidence,provider_checks,target,active};
}
const processBootId=random(16);
let qualificationState={enabled:env.CORE_QUALIFICATION_ENABLED==='true',ready:false},qualificationTimer;
async function prepareQualification(){
 if(env.CORE_QUALIFICATION_ENABLED!=='true')return;
 try{const report=await bootstrapQualification(core);qualificationState={...report,ready:true};console.log('provider.qualification_ready',JSON.stringify(qualificationState));}
 catch(e){qualificationState={enabled:true,ready:false,error:'QUALIFICATION_BOOTSTRAP_PENDING'};console.error('provider.qualification_pending',e.message);qualificationTimer=setTimeout(prepareQualification,15000);qualificationTimer.unref();}
}
const rate=new Map();
let backupState={enabled:env.OFFSITE_BACKUP_ENABLED==='true',last:null};
const backupEnv={...env,CORE_DB_PATH:core.databasePath};
const backupRunner=startOffsiteBackup({env:backupEnv,onStatus:status=>{const proof={...status,source_commit:env.RAILWAY_GIT_COMMIT_SHA||'local'};backupState={enabled:true,last:proof};console.log('provider.offsite_backup',JSON.stringify(proof));}});
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.woff2':'font/woff2','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg'};
function send(res,status,data,type='application/json; charset=utf-8',extra={}){res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',...extra});res.end(type.startsWith('application/json')?JSON.stringify(data):data);}
async function readBody(req,limit=65536){if(!String(req.headers['content-type']||'').startsWith('application/json'))fail(415,'JSON_REQUIRED');let size=0,chunks=[];for await(const c of req){size+=c.length;if(size>limit)fail(413,'BODY_TOO_LARGE');chunks.push(c);}return Buffer.concat(chunks).toString('utf8');}
function panelSession(req){const raw=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('stp_session='))?.slice(12);if(!raw||raw.length>100)return null;const named=staff.session(raw);if(named)return named;if(core.deploymentIdentity.environment!=='sandbox'&&!staff.readiness().bootstrap_available)return null;return core.get('SELECT * FROM panel_sessions WHERE id_hash=? AND expires_at>?',sha(raw),Date.now());}
function cookie(value,maxAge){const secure=env.NODE_ENV==='production';return `stp_session=${value}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${maxAge}${secure?'; Secure':''}`;}
function originGuard(req){if(req.headers['sec-fetch-site']==='cross-site')fail(403,'INVALID_ORIGIN');if(req.headers.origin){let origin;try{origin=new URL(req.headers.origin);}catch{fail(403,'INVALID_ORIGIN');}if(origin.host!==req.headers.host)fail(403,'INVALID_ORIGIN');}}
const admin=session=>{if(session?.kind==='staff'){requireStaff(core,session,'operations:write',{fresh:false});return;}if(!session||session.role!=='admin')fail(403,'READ_ONLY_ROLE');if(core.deploymentIdentity.environment!=='sandbox')fail(403,'NAMED_STAFF_REQUIRED');};
const actor=session=>session.kind==='staff'?'staff:'+session.staff_id:'panel:'+session.role;
// Account limits are durable; the peer limit cannot be bypassed with a forged forwarding header.
const authIp=req=>String(req.socket.remoteAddress||'unknown').slice(0,100);
function sendStaffSession(res,result){const {token,max_age,...body}=result;send(res,200,body,undefined,{'Set-Cookie':cookie(token,max_age)});}
const server=createServer({maxHeaderSize:16384},async(req,res)=>{
 try{
  const u=new URL(req.url||'/','http://localhost'),path=u.pathname,method=req.method||'GET';
  if((method==='GET'||method==='HEAD')&&path.startsWith('/api/catalog-art/')){
   const asset=path.slice('/api/catalog-art/'.length);
   if(!['uno-luck-cover.webp','mahjong-cover.jpg','skygate-cover.jpeg'].includes(asset))fail(404,'NOT_FOUND');
   const content=await readFile(resolve(root,'catalog-art',asset));
   res.writeHead(200,{'Content-Type':asset.endsWith('.webp')?'image/webp':'image/jpeg','Content-Length':content.length,'Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff'});
   res.end(method==='HEAD'?undefined:content);return;
  }
  if(path==='/health/backup'&&method==='GET'){const report=backupReadiness(backupState,{env});send(res,report.ok?200:503,report);return;}
  if(path==='/health'&&method==='GET'){core.get('SELECT 1');const last=core.get('SELECT id,status,updated_at FROM selftests ORDER BY created_at DESC LIMIT 1');send(res,200,{ok:true,status:'ok',app:'soft-tech-provider-core',name:'XDPLAY Provider Core',version:'1.1.0',environment:core.deploymentIdentity.environment,deployment_identity:core.deploymentIdentity,isolation_readiness:core.isolation,production_enabled:false,qualification:qualificationState,process_boot_id:processBootId,uptime_seconds:Math.floor(process.uptime()),memory_rss_bytes:process.memoryUsage().rss,cpu_usage_microseconds:process.cpuUsage(),persistent:true,replicas_supported:1,acceptance:last||null,source_commit:env.RAILWAY_GIT_COMMIT_SHA||'local'});return;}
  if(path.startsWith('/api/v4/agency-game/')){
   if(method!=='POST')fail(405,'METHOD_NOT_ALLOWED');const raw=await readBody(req);const key=core.authenticate({method,path:u.pathname+u.search,body:raw,headers:req.headers},true);
   const result=await core.engineAction(key,path.slice('/api/v4/agency-game/'.length),json(raw));send(res,200,result);return;
  }
  if(path.startsWith('/v1/')){
   const raw=method==='POST'?await readBody(req):'';const p=core.authenticate({method,path:u.pathname+u.search,body:raw,headers:req.headers});const op=p.operator;
   const data=raw?json(raw):{};
   if(path==='/v1/provider-release'&&method==='GET'){
    core.requireScope(p,'games:read');core.ensureOperatorEnabled(op);
    const recorded=core.get("SELECT 1 FROM meta WHERE key='active_provider_release'");
    const live=Boolean(recorded) && (await providerReleaseState()).active;
    send(res,200,{provider_production_enabled:live,revision:env.RAILWAY_GIT_COMMIT_SHA||null});return;
   }
   if(path==='/v1/games'&&method==='GET'){core.requireScope(p,'games:read');core.ensureOperatorEnabled(op);send(res,200,{games:core.games(op)});return;}
   if(path==='/v1/game-launches'&&method==='POST'){core.requireScope(p,'sessions:write');if(Object.keys(data).some(k=>!['game_id','player_ref','currency','return_url'].includes(k)))fail(422,'UNKNOWN_FIELD');send(res,200,core.createLaunch(op,data,req.headers['idempotency-key'],'operator:'+op.id));return;}
   let m=path.match(/^\/v1\/sessions\/(ss_[\w-]+)(\/revoke)?$/);
   if(m){core.requireScope(p,m[2]?'sessions:write':'reports:read');if(m[2]&&method==='POST'){send(res,200,core.revoke(op.id,m[1],'operator:'+op.id));return;}if(!m[2]&&method==='GET'){send(res,200,core.sessionView(core.session(m[1],op.id)));return;}}
   m=path.match(/^\/v1\/rounds\/(rd_[\w-]+)$/);if(m&&method==='GET'){core.requireScope(p,'reports:read');send(res,200,core.round(m[1],op.id));return;}
   if(method==='GET'&&['/v1/sessions','/v1/transactions'].includes(path)){core.requireScope(p,'reports:read');const result=core.reports(op.id,{limit:u.searchParams.get('limit'),offset:u.searchParams.get('offset')});send(res,200,{data:path.endsWith('sessions')?result.sessions:result.transactions,pagination:result.pagination});return;}
   if(path==='/v1/reconciliation'&&method==='GET'){core.requireScope(p,'reports:read');send(res,200,core.reconciliation(op.id,'operator:'+op.id,false));return;}
   if(path==='/v1/openapi.json'&&method==='GET'){core.requireScope(p,'reports:read');send(res,200,spec());return;}
   fail(404,'NOT_FOUND');
  }
  if(path.startsWith('/api/')){
   if(method==='POST')originGuard(req);
   const session=panelSession(req);
   if(path==='/api/session'&&method==='GET'){send(res,200,{authenticated:!!session,role:session?.role||null,csrf:session?.csrf||null,identity:session?staff.identity(session):null,staff_bootstrap_available:staff.readiness().bootstrap_available,version:'1.0.0',environment:core.deploymentIdentity.environment,deployment_identity:core.deploymentIdentity});return;}
   if(path==='/api/staff/login'&&method==='POST'){send(res,200,await staff.login(json(await readBody(req)),authIp(req)));return;}
   if(path==='/api/staff/mfa'&&method==='POST'){sendStaffSession(res,staff.verifyMfa(json(await readBody(req)),authIp(req)));return;}
   if(path==='/api/staff/activate'&&method==='POST'){send(res,200,await staff.activate(json(await readBody(req)),authIp(req)));return;}
   if(path==='/api/staff/enroll/confirm'&&method==='POST'){sendStaffSession(res,staff.confirmEnrollment(json(await readBody(req)),authIp(req)));return;}
   if(path==='/api/login'&&method==='POST'){
    if(core.deploymentIdentity.environment!=='sandbox'&&!staff.readiness().bootstrap_available)fail(403,'NAMED_STAFF_REQUIRED');
    const ip=authIp(req),now=Date.now();
    staff.consumeLimit('shared-login',ip,30);
    const attempts=(rate.get(ip)||[]).filter(t=>t>now-600000);if(attempts.length>=10)fail(429,'RATE_LIMITED');
    const p=json(await readBody(req));const valid=p.role==='admin'&&equal(p.password,env.PANEL_ADMIN_PASSWORD)||p.role==='auditor'&&equal(p.password,env.PANEL_AUDITOR_PASSWORD);
    if(!valid){attempts.push(now);if(rate.size>10000)rate.clear();rate.set(ip,attempts);fail(401,'INVALID_CREDENTIALS');}
    const token=random(36),csrf=random(24);core.run('INSERT INTO panel_sessions VALUES(?,?,?,?,?)',sha(token),p.role,csrf,now+8*3600000,now);rate.delete(ip);send(res,200,{role:p.role,csrf},undefined,{'Set-Cookie':cookie(token,8*3600)});return;
   }
   if(!session)fail(401,'UNAUTHENTICATED');
   if(method==='POST'&&!equal(req.headers['x-csrf-token']||'',session.csrf))fail(403,'CSRF_REQUIRED');
   if(path==='/api/logout'&&method==='POST'){if(session.kind==='staff')staff.logout(session);else core.run('DELETE FROM panel_sessions WHERE id_hash=?',session.id_hash);send(res,200,{success:true},undefined,{'Set-Cookie':cookie('',0)});return;}
   if(path==='/api/staff'&&method==='GET'){send(res,200,staff.list(session));return;}
   if(path==='/api/staff/bootstrap'&&method==='POST'){send(res,201,await staff.bootstrap(session,json(await readBody(req))));return;}
   if(path==='/api/staff'&&method==='POST'){send(res,201,staff.invite(session,json(await readBody(req))));return;}
   if(path==='/api/staff/step-up'&&method==='POST'){send(res,200,staff.stepUp(session,json(await readBody(req))));return;}
   if(path==='/api/staff/recovery-codes'&&method==='POST'){send(res,200,staff.regenerateRecovery(session,json(await readBody(req))));return;}
   if(path==='/api/staff/password'&&method==='POST'){sendStaffSession(res,await staff.changePassword(session,json(await readBody(req))));return;}
   if(path==='/api/staff/mfa/reset'&&method==='POST'){send(res,200,await staff.resetMfa(session,json(await readBody(req))),undefined,{'Set-Cookie':cookie('',0)});return;}
   const staffMatch=path.match(/^\/api\/staff\/(staff_[\w-]+)(?:\/(revoke|invite))?$/);
   if(staffMatch&&method==='POST'){send(res,200,staffMatch[2]==='revoke'?staff.revoke(session,staffMatch[1]):staffMatch[2]==='invite'?staff.reissueInvitation(session,staffMatch[1]):staff.update(session,staffMatch[1],json(await readBody(req))));return;}
   if(path==='/api/technical-inbox' && method==='GET'){
    requireStaff(core,session,'self:manage',{fresh:false});
    send(res,200,technicalInbox(core,session,technicalTarget(core,await walletReviewTarget(core))));return;
   }
   if(path==='/api/technical-inbox/export' && method==='GET'){
    requireStaff(core,session,'staff:manage');
    const target=technicalTarget(core,await walletReviewTarget(core));if(!target)fail(409,'RELEASE_TARGET_UNAVAILABLE');
    send(res,200,technicalPacket(core,target));return;
   }
   if(path==='/api/technical-inbox' && method==='POST'){
    requireStaff(core,session,'staff:manage');const input=json(await readBody(req,2*1024*1024));
    send(res,201,assignTechnical(core,session,input,technicalTarget(core,await walletReviewTarget(core))));return;
   }
   if(path==='/api/technical-inbox/options'&&method==='POST'){send(res,200,await technicalOptions(core,session,json(await readBody(req))));return;}
   if(path==='/api/technical-inbox/confirm'&&method==='POST'){send(res,200,await technicalConfirm(core,session,json(await readBody(req))));return;}
   if(path==='/api/wallet-reference-review' && method==='GET'){
    requireStaff(core,session,'self:manage',{fresh:false});send(res,200,walletReviewInbox(core,session,await walletReviewTarget(core)));return;
   }
   if(path==='/api/wallet-reference-review' && method==='POST'){
    requireStaff(core,session,'staff:manage');const data=json(await readBody(req));send(res,201,assignWalletReview(core,session,data,await walletReviewTarget(core)));return;
   }
   if(path==='/api/wallet-reference-review/options' && method==='POST'){send(res,200,await walletOptions(core,session,json(await readBody(req))));return;}
   if(path==='/api/wallet-reference-review/confirm' && method==='POST'){send(res,200,await walletConfirm(core,session,json(await readBody(req))));return;}
   if(path==='/api/provider-signing' && method==='GET'){
    requireStaff(core,session,'self:manage',{fresh:false});
    send(res,200,providerInbox(core,session,await currentProviderEvidence()));return;
   }
   if(path==='/api/provider-signing' && method==='POST'){send(res,201,assignProviderSigners(core,session,json(await readBody(req))));return;}
   if(path==='/api/provider-signing/options' && method==='POST'){send(res,200,await providerOptions(core,session,json(await readBody(req)),currentProviderEvidence));return;}
   if(path==='/api/provider-signing/confirm' && method==='POST'){send(res,200,await confirmProvider(core,session,json(await readBody(req)),currentProviderEvidence));return;}
   if(path==='/api/recovery-review' && method==='GET'){send(res,200,recoveryInbox(core,session));return;}
   if(path==='/api/recovery-review' && method==='POST'){send(res,201,assignReview(core,session,json(await readBody(req))));return;}
   if(path==='/api/recovery-review/options' && method==='POST'){send(res,200,await reviewOptions(core,session,json(await readBody(req))));return;}
   if(path==='/api/recovery-review/confirm' && method==='POST'){send(res,200,await finishReview(core,session,json(await readBody(req))));return;}
   if(path==='/api/backup-status'&&method==='GET'){admin(session);send(res,200,backupState);return;}
   if(path==='/api/release-control'&&method==='GET'){
    const mode=core.releaseMode();
    const {owner_legal,receipt,evidence,provider_checks,target,active}=await providerReleaseState();
    const {wallet_reference_verified,...legacyChecks}=provider_checks;
    const walletReceipts=receipt.operator_wallet_profiles || [];
    const certifiedOperators=walletReceipts.length ? certifiedWalletProfiles(core.all(
      `SELECT o.id,o.environment,o.wallet_url,o.currency,o.scale,COALESCE(p.version,1) AS wallet_protocol_version
       FROM operators o LEFT JOIN operator_wallet_protocol p ON p.operator_id=o.id
       WHERE o.internal=0 AND o.environment=? AND o.wallet_mode='seamless'`,core.deploymentIdentity.environment),walletReceipts) : [];
    send(res,200,{mode,provider_activation_target:target,provider_production_enabled:active,production_enabled:false,deployment_identity:core.deploymentIdentity,isolation_readiness:core.isolation,qualification:qualificationState,credits:'virtual_nonredeemable',backup:backupState,backup_readiness:backupReadiness(backupState,{env}),staff_readiness:staff.readiness(),evidence,owner_legal,
      checks:{...legacyChecks,external_wallet_certified:evidence.wallet},
      provider_checks,provider_release_ready:receipt.provider_ready === true,
      certified_operator_ids:certifiedOperators,message:'Production requires independent release approval.'});return;
   }
   if(path==='/api/release-control/verify-signatures'&&method==='POST'){
    requireStaff(core,session,'release:legal');
    if(core.deploymentIdentity.environment!=='production')fail(409,'PRODUCTION_RELEASE_REQUIRED');
    const ownerOriginal=ownerLegalStatus(core).signed_original || null;
    const reviewReceipt=recoveryReceipt(core);
    const providerInboxReceipt=providerSigningReceipt(core),wallet=await activeWalletReview();
    const receipt=await releaseMaterials({fresh:true,walletReviewReceipt:wallet.receipt,providerInboxReceipt,ownerOriginal,reviewReceipt});
    if((walletReceipt(core,wallet.target)?.id??null)!==(wallet.receipt?.id??null) || JSON.stringify(providerInboxReceipt)!==JSON.stringify(providerSigningReceipt(core)) || (recoveryReceipt(core)?.review_id || null)!==(reviewReceipt?.review_id || null))fail(409,'REVIEW_CHANGED');
    if((ownerLegalStatus(core).signed_original?.verification_id || null)!==(ownerOriginal?.verification_id || null))fail(409,'LEGAL_DECISION_CHANGED');
    const owner=requireStaff(core,session,'release:legal');
    const check={status:receipt.status,ready:receipt.complete,report:receipt.owner_review || null};
    core.audit('staff:'+owner.staff_id,'release.owner_signature_check',core.deploymentIdentity.deployment_id,{
      status:check.status,bundle_sha256:check.report?.bundle_sha256 || null,source_commit:env.RAILWAY_GIT_COMMIT_SHA
    });
    send(res,200,check);return;
   }
   if(path==='/api/release-control'&&method==='POST'){
    admin(session);const data=json(await readBody(req));
    if(data.action==='owner_legal'){send(res,200,recordOwnerLegal(core,session,data));return;}
    if(data.action==='activate_provider'){
     requireStaff(core,session,'release:activate');
     if(data.confirmation!=='CONFIRM PROVIDER PRODUCTION')fail(422,'CONFIRMATION_REQUIRED');
     const {target,active}=await providerReleaseState();
     const signer=requireStaff(core,session,'release:activate');
     if(!target || target!==data.target)fail(409,'CURRENT_RELEASE_EVIDENCE_REQUIRED');
     if(!active)core.transaction(()=>{
      core.run("INSERT INTO meta(key,value) VALUES('active_provider_release',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",target);
      core.audit('staff:'+signer.staff_id,'provider.production_activated',core.deploymentIdentity.deployment_id,{target,rollout:env.RAILWAY_DEPLOYMENT_ID});
     });
     send(res,200,{provider_production_enabled:true,target});return;
    }
    if(!['sandbox','preproduction'].includes(data.mode))fail(409,'PRODUCTION_LOCKED');
    if(data.confirmation!=='CONFIRM '+data.mode.toUpperCase())fail(422,'CONFIRMATION_REQUIRED');
    const old=core.get('SELECT value FROM meta WHERE key=?','release_mode')?.value||'sandbox';
    if(data.mode==='preproduction'&&!backupReadiness(backupState,{env}).ok)fail(409,'BACKUP_NOT_VERIFIED');
    if(data.mode==='preproduction'||core.get("SELECT 1 FROM meta WHERE key='active_provider_release'"))requireStaff(core,session,'release:activate');
    core.transaction(()=>{core.run("DELETE FROM meta WHERE key='active_provider_release'");core.run('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','release_mode',data.mode);core.audit(actor(session),'release.mode_changed','provider',{from:old,to:data.mode,credits:'virtual_nonredeemable'});});
    send(res,200,{mode:data.mode,production_enabled:false});return;
   }
   if(path==='/api/release-requests'&&method==='GET'){send(res,200,{requests:core.releaseRequests()});return;}
   if(path==='/api/release-requests'&&method==='POST'){const p=json(await readBody(req));send(res,201,core.requestRelease(p.operator_id,p.game_id,p.mode,session));return;}
   let releaseMatch=path.match(/^\/api\/release-requests\/(rel_[\w-]+)\/(validate|approve|activate|reject|cancel)$/);
   if(releaseMatch&&method==='POST'){send(res,200,core.advanceRelease(releaseMatch[1],releaseMatch[2],session));return;}
   if(path==='/api/bootstrap'&&method==='GET'){send(res,200,{...core.bootstrap(session.role),identity:staff.identity(session)});return;}
   if(path==='/api/download/openapi.json'&&method==='GET'){send(res,200,spec(),undefined,{'Content-Disposition':'attachment; filename="xdplay-provider-openapi-v1.json"'});return;}
   if(path==='/api/download/developer.html'&&method==='GET'){send(res,200,developerHTML(),'text/html; charset=utf-8',{'Content-Disposition':'attachment; filename="xdplay-provider-api-v1.html"'});return;}
   if(path==='/api/download/client.mjs'&&method==='GET'){send(res,200,signingExample,'text/javascript; charset=utf-8',{'Content-Disposition':'attachment; filename="xdplay-client-example.mjs"'});return;}
   if(path==='/api/operators'&&method==='POST'){admin(session);send(res,201,core.createOperator(json(await readBody(req)),actor(session)));return;}
   let policyMatch=path.match(/^\/api\/operators\/([\w-]+)\/games\/([\w-]+)\/mode$/);
   if(policyMatch&&method==='POST'){admin(session);const p=json(await readBody(req));if(Object.keys(p).some(k=>k!=='mode'))fail(422,'UNKNOWN_FIELD');send(res,200,core.setOperatorGameMode(policyMatch[1],policyMatch[2],p.mode,actor(session)));return;}
   let m=path.match(/^\/api\/operators\/([\w-]+)(\/keys)?$/);
   if(m&&method==='POST'){admin(session);send(res,200,m[2]?core.rotateKey(m[1],actor(session)):core.updateOperator(m[1],json(await readBody(req)),actor(session)));return;}
   if(path==='/api/game-launches'&&method==='POST'){admin(session);const p=json(await readBody(req));send(res,200,core.createLaunch(core.internalOperator(),{game_id:p.game_id,player_ref:p.player_ref||'owner-qa',return_url:env.CORE_PUBLIC_ORIGIN||'https://soft-tech-provider-panel.up.railway.app'},p.idempotency_key||random(24),actor(session)));return;}
   m=path.match(/^\/api\/games\/([\w-]+)$/);if(m&&method==='POST'){admin(session);send(res,200,core.setGame(m[1],json(await readBody(req)),actor(session)));return;}
   if(path==='/api/healthcheck'&&method==='POST'){admin(session);send(res,200,{games:await core.refreshHealth()});return;}
   if(path==='/api/reconcile'&&method==='POST'){admin(session);const p=json(await readBody(req));send(res,200,core.reconciliation(p.operator_id||null,actor(session)));return;}
   if(path==='/api/reports'&&method==='GET'){send(res,200,core.reports(u.searchParams.get('operator_id'),{game:u.searchParams.get('game_id'),limit:u.searchParams.get('limit'),offset:u.searchParams.get('offset')}));return;}
   if(path==='/api/acceptance'&&method==='GET'){send(res,200,core.all('SELECT * FROM selftests ORDER BY created_at DESC LIMIT 10').map(x=>({...x,result:JSON.parse(x.result_json),result_json:undefined})));return;}
   fail(404,'NOT_FOUND');
  }
  if(method!=='GET'&&method!=='HEAD')fail(405,'METHOD_NOT_ALLOWED');
  const file=path==='/'?'/index.html':path;
  if(!['/index.html','/app.js','/staff.js','/style.css','/core.css','/Minecraft.woff2','/logo.png','/xdplay-logo-locked.webp'].includes(file))fail(404,'NOT_FOUND');
  const bytes=file==='/staff.js'?staffScript:await readFile(resolve(root,'.'+file)),type=types[extname(file)]||'application/octet-stream';
  send(res,200,method==='HEAD'?'':bytes,type,{'Cache-Control':file.endsWith('.html')?'no-store':'public, max-age=60','Content-Security-Policy':"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"});
 }catch(e){if(!res.headersSent)send(res,e.status||500,{error:e.code||'INTERNAL_ERROR',message:e instanceof Fault?e.message:'Request failed safely; use original request ID to retry'});else res.destroy();if(!(e instanceof Fault))console.error('provider.error',e?.message);}
});
server.requestTimeout=20000;server.headersTimeout=10000;
server.listen(port,'0.0.0.0',()=>{
 console.log('XDPLAY Provider Core v1 listening on '+port);
 if(core.deploymentIdentity.environment==='production'){
  const legal=ownerLegalStatus(core);
  console.log('provider.archived_document',JSON.stringify({verified:Boolean(legal.signed_original),source_commit:env.RAILWAY_GIT_COMMIT_SHA}));
 }
 void core.refreshHealth().catch(()=>{});
 void prepareQualification();
 if(env.CORE_ACCEPTANCE_RUN){import('./test/acceptance.mjs').then(m=>m.runAcceptance(core,env.CORE_ACCEPTANCE_RUN)).catch(e=>console.error('acceptance.failed',e.message));}
});
const healthTimer=setInterval(()=>void core.refreshHealth().catch(()=>{}),60000);healthTimer.unref();
const recoveryTimer=setInterval(()=>void core.recover().catch(()=>{}),30000);recoveryTimer.unref();
function shutdown(){backupRunner.stop();clearTimeout(qualificationTimer);clearInterval(healthTimer);clearInterval(recoveryTimer);server.close(()=>{core.close();process.exit(0);});setTimeout(()=>process.exit(1),15000).unref();}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
