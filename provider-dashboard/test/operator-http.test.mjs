import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,createHmac,randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';

const sha=s=>createHash('sha256').update(s).digest('hex');
const random=()=>randomBytes(16).toString('hex');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function freePort(){const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));return port;}
function signed({url,method='GET',body='',credential,nonce=random(),idempotencyKey}){
 const u=new URL(url),ts=String(Math.floor(Date.now()/1000));
 const canonical=['softtech.v1',method,u.pathname+u.search,ts,nonce,sha(body)].join('\n');
 const signature=createHmac('sha256',credential.secret).update(canonical).digest('hex');
 return {method,headers:{'X-SoftTech-Key':credential.key_id,'X-SoftTech-Timestamp':ts,'X-SoftTech-Nonce':nonce,'X-SoftTech-Signature':signature,...(body?{'Content-Type':'application/json'}:{}),...(idempotencyKey?{'Idempotency-Key':idempotencyKey}:{})},...(body?{body}:{})};
}
test('independent operator HTTP conformance: signed game listing, launch, tenant isolation and replay', {timeout:45000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'st-operator-http-'));
 const port=await freePort(),base='http://127.0.0.1:'+port;
 const env={...process.env,NODE_ENV:'test',PORT:String(port),CORE_DB_PATH:join(dir,'core.sqlite'),PANEL_ADMIN_PASSWORD:'admin-test-password-123456',PANEL_AUDITOR_PASSWORD:'auditor-test-password-123456',PANEL_SESSION_SECRET:'test-root-secret-longer-than-32-chars-123456789',CORE_PUBLIC_ORIGIN:base,UNO_PROVIDER_ORIGIN:base,MAHJONG_PROVIDER_ORIGIN:base,SKYGATE_PROVIDER_ORIGIN:base,CORE_ENGINE_KEYS_JSON:'[]',OFFSITE_BACKUP_ENABLED:'false'};
 const child=spawn(process.execPath,['server.mjs'],{cwd:fileURLToPath(new URL('../',import.meta.url)),env,stdio:['ignore','pipe','pipe']});
 let spawnError;
 child.once('error',error=>{spawnError=error;});
 let logs='';child.stdout.on('data',d=>logs+=d);child.stderr.on('data',d=>logs+=d);
 try{
  let healthy=false;
  for(let i=0;i<60;i++){if(spawnError||child.exitCode!==null)break;try{const r=await fetch(base+'/health');if(r.ok){healthy=true;break;}}catch{}await pause(200);}
  assert.equal(healthy,true,'core did not become healthy: '+(spawnError?.message||logs));
  const health=await (await fetch(base+'/health')).json();
  assert.equal(health.deployment_identity.environment,'sandbox');
  assert.equal(health.deployment_identity.identity_bound,true);
  assert.equal(health.deployment_identity.physical_isolation_verified,false);
  assert.equal(health.platform_deployment_id,null);
  assert.deepEqual(health.persistent_volume,{required:false,verified:false,verification:'not_required_local',filesystem_type:null});
  assert.equal(health.persistent,false);
  const backupHealth=await fetch(base+'/health/backup');
  assert.equal(backupHealth.status,503,'A reachable database must not imply verified offsite backup');
  const backupProof=await backupHealth.json();
  assert.equal(backupProof.backup_verified,false);assert.equal(backupProof.reason,'BACKUP_DISABLED');
  assert.equal('key' in backupProof,false);assert.equal('error' in backupProof,false);
  const login=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role:'admin',password:env.PANEL_ADMIN_PASSWORD})});
  assert.equal(login.status,200);
  const {csrf}=await login.json(),cookie=login.headers.get('set-cookie').split(';')[0];
  const makeOperator=async(name)=>{
   const r=await fetch(base+'/api/operators',{method:'POST',headers:{Cookie:cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json'},body:JSON.stringify({name,games:['uno-luck','mahjong-wild','skygate-5000'],currency:'VCOIN',scale:2})});
   assert.equal(r.status,201);return r.json();
  };
  const release=await fetch(base+'/api/release-control',{headers:{Cookie:cookie}});
  assert.equal(release.status,200);const releaseState=await release.json();assert.equal(releaseState.production_enabled,false);
  assert.equal(releaseState.checks.backup_verified,false);assert.equal(releaseState.checks.environment_isolation,false);
  assert.equal(releaseState.deployment_identity.deployment_id,health.deployment_identity.deployment_id);
  const production=await fetch(base+'/api/release-control',{method:'POST',headers:{Cookie:cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json'},body:JSON.stringify({mode:'production',confirmation:'CONFIRM PRODUCTION'})});
  assert.equal(production.status,409,'Production must remain locked');
  const preprod=await fetch(base+'/api/release-control',{method:'POST',headers:{Cookie:cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json'},body:JSON.stringify({mode:'preproduction',confirmation:'CONFIRM PREPRODUCTION'})});
  assert.equal(preprod.status,409,'Preproduction requires verified remote backup');
  const sandbox=await fetch(base+'/api/release-control',{method:'POST',headers:{Cookie:cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json'},body:JSON.stringify({mode:'sandbox',confirmation:'CONFIRM SANDBOX'})});
  assert.equal(sandbox.status,200);
  const a=await makeOperator('Conformance Operator A'),b=await makeOperator('Conformance Operator B');
  assert.notEqual(a.credential.key_id,b.credential.key_id);
  const identityUrl=base+'/v1/api-identity', challenge=randomBytes(24).toString('hex');
  const identity=await fetch(identityUrl,signed({url:identityUrl,method:'POST',body:JSON.stringify({challenge}),credential:a.credential}));
  assert.equal(identity.status,200);
  const proof=await identity.json();
  const expected=['xdplay.api-identity.v1','sandbox',health.deployment_identity.deployment_id,a.credential.key_id,challenge].join('\n');
  assert.equal(proof.signature,createHmac('sha256',a.credential.secret).update(expected).digest('hex'));
  const receiptPath=base+'/v1/rounds/rd_missing/verification';
  const missing=await fetch(receiptPath,signed({url:receiptPath,method:'POST',body:'{}',credential:a.credential}));
  assert.equal(missing.status,404);assert.equal((await missing.json()).error,'ROUND_NOT_FOUND');
  const anonymous=await fetch(receiptPath,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  assert.equal(anonymous.status,401);
  const lookup=await fetch(base+'/public/v1/verify-round',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({code:'XD1-'+'00'.repeat(16)})});
  assert.equal(lookup.status,404);assert.equal((await lookup.json()).error,'RECEIPT_NOT_FOUND');
  assert.equal(lookup.headers.get('cache-control'),'no-store');

  const releaseRequest=await fetch(base+'/api/release-requests',{method:'POST',headers:{Cookie:cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json'},body:JSON.stringify({operator_id:a.operator.id,game_id:'uno-luck',mode:'preproduction'})});
  assert.equal(releaseRequest.status,403,'Shared sandbox access cannot request releases');
  assert.equal((await releaseRequest.json()).error,'NAMED_STAFF_REQUIRED');
  const prodRequest=await fetch(base+'/api/release-requests',{method:'POST',headers:{Cookie:cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json'},body:JSON.stringify({operator_id:b.operator.id,game_id:'uno-luck',mode:'production'})});
  assert.equal(prodRequest.status,409,'Production requests remain locked');
  const modePath='/api/operators/'+a.operator.id+'/games/uno-luck/mode';
  const setMode=async(mode)=>fetch(base+modePath,{method:'POST',headers:{Cookie:cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json'},body:JSON.stringify({mode})});
  const prodMode=await setMode('production');
  assert.equal(prodMode.status,409,'Per-game production cannot bypass global gate');
  const premature=await setMode('preproduction');
  assert.equal(premature.status,409,'Per-game preproduction cannot bypass global gate');
  const disabled=await setMode('disabled');
  assert.equal(disabled.status,200);
  const forbiddenBody=JSON.stringify({game_id:'uno-luck',player_ref:'blocked-player',currency:'VCOIN'});
  const forbidden=await fetch(base+'/v1/game-launches',signed({url:base+'/v1/game-launches',method:'POST',body:forbiddenBody,credential:a.credential,idempotencyKey:'mode-disabled-launch-001'}));
  assert.equal(forbidden.status,403,'Disabled operator game must reject signed launches');
  const unaffected=await fetch(base+'/v1/games',signed({url:base+'/v1/games',credential:b.credential}));
  assert.equal(unaffected.status,200,'Other operator must remain unaffected');
  const restored=await setMode('sandbox');
  assert.equal(restored.status,200);

  const gameReq=signed({url:base+'/v1/games',credential:a.credential});
  const games=await fetch(base+'/v1/games',gameReq);
  assert.equal(games.status,200);assert.equal((await games.json()).games.length,3);
  const replay=await fetch(base+'/v1/games',gameReq);
  assert.equal(replay.status,409);assert.equal((await replay.json()).error,'REPLAY_DETECTED');
  const body=JSON.stringify({game_id:'uno-luck',player_ref:'test-player-1',currency:'VCOIN'});
  const launch=await fetch(base+'/v1/game-launches',signed({url:base+'/v1/game-launches',method:'POST',body,credential:a.credential,idempotencyKey:'external-conformance-launch-001'}));
  assert.equal(launch.status,200);
  const launched=await launch.json();assert.match(launched.session_id,/^ss_/);
  const own=await fetch(base+'/v1/sessions/'+launched.session_id,signed({url:base+'/v1/sessions/'+launched.session_id,credential:a.credential}));
  assert.equal(own.status,200);
  const other=await fetch(base+'/v1/sessions/'+launched.session_id,signed({url:base+'/v1/sessions/'+launched.session_id,credential:b.credential}));
  assert.equal(other.status,404);
  const repeated=await fetch(base+'/v1/game-launches',signed({url:base+'/v1/game-launches',method:'POST',body,credential:a.credential,idempotencyKey:'external-conformance-launch-001'}));
  assert.equal(repeated.status,200);
  assert.equal((await repeated.json()).session_id,launched.session_id);
  const burst=await Promise.all(Array.from({length:100},(_,i)=>{
   const credential=i%2===0?a.credential:b.credential;
   return fetch(base+'/v1/games',signed({url:base+'/v1/games',credential}));
  }));
  assert.equal(burst.filter(x=>x.status!==200).length,0,'concurrent signed game catalog calls failed');
  const logout=await fetch(base+'/api/logout',{method:'POST',headers:{Cookie:cookie,'X-CSRF-Token':csrf}});
  assert.equal(logout.status,200);
 }finally{child.kill('SIGTERM');await new Promise(r=>{if(spawnError||child.exitCode!==null||child.signalCode!==null)r();else{child.once('exit',r);setTimeout(()=>{child.kill('SIGKILL');r();},3000).unref();}});child.stdout.destroy();child.stderr.destroy();await rm(dir,{recursive:true,force:true});}
});
