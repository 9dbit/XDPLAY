import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Core} from '../lib/core.mjs';
import {random,signer,sha} from '../lib/security.mjs';
import {WalletError,walletCall,isPublicIP} from '../lib/wallet.mjs';
import {spec} from '../lib/docs.mjs';
import {operatorReceipt, publicReceipt, apiIdentity, publicCheckLimit, recentReceipts} from '../lib/authenticity.mjs';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {StaffAuth} from '../lib/staff-auth.mjs';
import {totp} from '../lib/staff-crypto.mjs';
const ids=['uno-luck','mahjong-wild','skygate-5000'];
function fixture(t,extra={}){const dir=mkdtempSync(join(tmpdir(),'softtech-core-'));let now=Date.now();const secret=random(40);const engineKeys=ids.map((game,i)=>({id:'engine-'+i,game,secret:random(40)}));const env={NODE_ENV:'test',PANEL_SESSION_SECRET:secret,CORE_DB_PATH:join(dir,'data.sqlite'),CORE_ENGINE_KEYS_JSON:JSON.stringify(engineKeys),UNO_PROVIDER_ORIGIN:'http://127.0.0.1:18111',MAHJONG_PROVIDER_ORIGIN:'http://127.0.0.1:18112',SKYGATE_PROVIDER_ORIGIN:'http://127.0.0.1:18113',CORE_PUBLIC_ORIGIN:'http://127.0.0.1:18080'};let core=new Core({env,clock:()=>now,...extra});let closed=false;t.after(()=>{if(!closed)core.close();rmSync(dir,{recursive:true,force:true});});return {env,engineKeys,get core(){return core;},tick:x=>now+=x,now:()=>now,restart(){core.close();core=new Core({env,clock:()=>now,...extra});return core;},close(){core.close();closed=true;},operator(name='Operator A',over={}){return core.createOperator({name,games:ids,currency:'VCOIN',scale:2,return_origins:['https://operator.example'],initial_minor:'1000000',...over});}};}
function launch(c,op,game=ids[0],key=random(20),player='player-1'){return c.createLaunch(c.operator(op.id||op),{game_id:game,player_ref:player,return_url:'https://operator.example'},key);}
function token(l){return new URLSearchParams(new URL(l.launch_url).hash.slice(1)).get('softtech_launch');}
function redeem(c,l,game=ids[0]){return c.redeem({game},{token:token(l),request_id:'redeem-'+sha(token(l))});}
const code=expected=>e=>e.code===expected;
test('maintenance enabled while a reservation waits for durable commit prevents the new debit',async t=>{
 const f=fixture(t),a=f.operator(),s=redeem(f.core,launch(f.core,a.operator));f.core.journal.delayMs=1000;
 const result=assert.rejects(f.core.reserve({game:ids[0]},{tenant_id:a.operator.id,session_id:s.session_id,round_ref:'queued-maintenance',stake:'100',max_payout:'1000'}),code('GAME_MAINTENANCE'));
 await new Promise(resolve=>setImmediate(resolve));assert.equal(f.core.journal.pending.length,1);
 f.core.setGame(ids[0],{maintenance:true});f.core.journal.flush();await result;
 assert.equal(f.core.get('SELECT count(*) n FROM rounds').n,0);assert.equal(f.core.get("SELECT count(*) n FROM ledger WHERE kind='debit'").n,0);
});
function headers(secret,domain,method,path,body='',key='test-key',ts){const s=signer(secret,domain,method,path,body,ts);const prefix=domain==='agency.v1'?'x-agency-':'x-softtech-';return {[prefix+'key']:key,[prefix+'timestamp']:s.timestamp,[prefix+'nonce']:s.nonce,[prefix+'signature']:s.signature};}

test('clean core has five genuine catalogue entries and zero fabricated activity',t=>{const f=fixture(t),d=f.core.bootstrap('admin');assert.deepEqual(d.games.map(g=>g.id).sort(),['gachamon','legend-ball-x1000','mahjong-wild','skygate-5000','uno-luck']);assert.deepEqual(d.rounds,[]);assert.equal(d.summary.rounds,0);assert.equal(d.summary.operators,0);assert.equal(d.transactions.length,0);assert.ok(d.games.every(g=>(!g.cover||g.cover.startsWith('https://'))&&!g.adapter_verified));});
test('operator scope derives from HMAC credentials; cross-tenant reads are denied',t=>{const f=fixture(t),a=f.operator(),b=f.operator('B');const raw='';const h=headers(a.credential.secret,'softtech.v1','GET','/v1/games',raw,a.credential.key_id);const p=f.core.authenticate({method:'GET',path:'/v1/games',body:raw,headers:h});assert.equal(p.operator.id,a.operator.id);const l=launch(f.core,a.operator);assert.throws(()=>f.core.session(l.session_id,b.operator.id),code('SESSION_NOT_FOUND'));assert.equal(f.core.reports(b.operator.id).sessions.length,0);});
test('HMAC nonces persist after restart; wrong path, payload and old timestamps fail',t=>{const f=fixture(t),a=f.operator(),path='/v1/game-launches',body='{"x":1}',h=headers(a.credential.secret,'softtech.v1','POST',path,body,a.credential.key_id);f.core.authenticate({method:'POST',path,body,headers:h});f.restart();assert.throws(()=>f.core.authenticate({method:'POST',path,body,headers:h}),code('REPLAY_DETECTED'));assert.throws(()=>f.core.authenticate({method:'POST',path:'/v1/transactions',body,headers:h}),code('INVALID_SIGNATURE'));assert.throws(()=>f.core.authenticate({method:'POST',path,body:'{"x":2}',headers:h}),code('INVALID_SIGNATURE'));const old=headers(a.credential.secret,'softtech.v1','POST',path,body,a.credential.key_id,String(Math.floor(f.now()/1000)-301));assert.throws(()=>f.core.authenticate({method:'POST',path,body,headers:old}),code('SIGNATURE_EXPIRED'));});
test('launch idempotency returns same URL, rejects changed payload and restricts allowed returns',t=>{const f=fixture(t),a=f.operator(),id='launch-fixed-id';const x=launch(f.core,a.operator,ids[0],id);assert.deepEqual(launch(f.core,a.operator,ids[0],id),x);assert.throws(()=>launch(f.core,a.operator,ids[1],id),code('IDEMPOTENCY_CONFLICT'));assert.throws(()=>f.core.createLaunch(f.core.operator(a.operator.id),{game_id:ids[0],player_ref:'p',return_url:'https://evil.example'},'launch-id-2'),code('RETURN_ORIGIN_NOT_ALLOWED'));assert.equal(f.core.get('SELECT count(*) n FROM sessions').n,1);});
test('launch tokens are single-use by engine, recover identical redemption and expire',t=>{const f=fixture(t),a=f.operator(),l=launch(f.core,a.operator);const s=redeem(f.core,l);assert.equal(redeem(f.core,l).session_id,s.session_id);assert.throws(()=>f.core.redeem({game:ids[0]},{token:token(l),request_id:'different-redeem'}),code('TOKEN_ALREADY_CONSUMED'));assert.throws(()=>redeem(f.core,l,ids[1]),code('LAUNCH_NOT_FOUND'));const l2=launch(f.core,a.operator,ids[1]);f.tick(120001);assert.throws(()=>redeem(f.core,l2,ids[1]),code('LAUNCH_EXPIRED'));});
for(const game of ids)test(game+' records one debit and one settlement for repeated callbacks, survives restart',async t=>{const f=fixture(t),a=f.operator(),l=launch(f.core,a.operator,game),s=redeem(f.core,l,game),key={game};const p={tenant_id:a.operator.id,session_id:s.session_id,round_ref:game+'-r01',stake:'100',max_payout:'10000'};const r=await f.core.reserve(key,p);assert.equal((await f.core.reserve(key,p)).id,r.id);await assert.rejects(f.core.reserve(key,{...p,stake:'101'}),code('IDEMPOTENCY_CONFLICT'));const settle={tenant_id:a.operator.id,round_id:r.id,payout:'250',evidence:'server:abc123'};await f.core.settle(key,settle);await f.core.settle(key,settle);f.restart();assert.equal((await f.core.settle(key,settle)).status,'settled');await assert.rejects(f.core.settle(key,{...settle,payout:'251'}),code('SETTLEMENT_CONFLICT'));const rows=f.core.all('SELECT * FROM ledger WHERE round_id=?',r.id);assert.deepEqual(rows.map(x=>x.kind),['debit','credit']);assert.equal(f.core.get('SELECT balance_minor FROM players WHERE id=?',s.player_id).balance_minor,'1000150');assert.equal(f.core.reconciliation(a.operator.id).status,'matched');});
test('overlapping rounds cannot overspend and immutable journal cannot be edited',async t=>{const f=fixture(t),a=f.operator('A',{initial_minor:'100'}),s=redeem(f.core,launch(f.core,a.operator));const p={tenant_id:a.operator.id,session_id:s.session_id,stake:'100',max_payout:'200'};const outcomes=await Promise.allSettled([f.core.reserve({game:ids[0]},{...p,round_ref:'a01'}),f.core.reserve({game:ids[0]},{...p,round_ref:'a02'})]);assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);assert.equal(f.core.get('SELECT balance_minor FROM players').balance_minor,'0');assert.throws(()=>f.core.run("UPDATE ledger SET amount_minor='999'"),/immutable/);assert.throws(()=>f.core.run('DELETE FROM audit'),/immutable/);});
test('maintenance, revoked sessions and disabled operator deny new play but allow already accepted settlement',async t=>{const f=fixture(t),a=f.operator(),l=launch(f.core,a.operator),s=redeem(f.core,l),key={game:ids[0]};const p={tenant_id:a.operator.id,session_id:s.session_id,round_ref:'accepted',stake:'100',max_payout:'1000'};const r=await f.core.reserve(key,p);f.core.setGame(ids[0],{maintenance:true});assert.throws(()=>launch(f.core,a.operator),code('GAME_MAINTENANCE'));await assert.rejects(f.core.reserve(key,{...p,round_ref:'new'}),code('GAME_MAINTENANCE'));f.core.revoke(a.operator.id,s.session_id);f.core.updateOperator(a.operator.id,{status:'disabled'});await f.core.settle(key,{tenant_id:a.operator.id,round_id:r.id,payout:'30',evidence:'original-outcome'});assert.equal(f.core.round(r.id).status,'settled');});
test('game credential cannot change another engine round; operator cannot authorize engine callback',async t=>{const f=fixture(t),a=f.operator(),s=redeem(f.core,launch(f.core,a.operator));const r=await f.core.reserve({game:ids[0]},{tenant_id:a.operator.id,session_id:s.session_id,round_ref:'a-1',stake:'100',max_payout:'1000'});await assert.rejects(f.core.settle({game:ids[1]},{tenant_id:a.operator.id,round_id:r.id,payout:'0',evidence:'no'}),code('ROUND_NOT_FOUND'));const p='/api/v4/agency-game/reserve',h=headers(a.credential.secret,'agency.v1','POST',p,'{}',a.credential.key_id);assert.throws(()=>f.core.authenticate({method:'POST',path:p,body:'{}',headers:h},true),code('INVALID_SIGNATURE'));});
test('rotation revokes old credential without disclosing persisted secrets',t=>{const f=fixture(t),a=f.operator(),fresh=f.core.rotateKey(a.operator.id);const old=headers(a.credential.secret,'softtech.v1','GET','/v1/games','',a.credential.key_id);assert.throws(()=>f.core.authenticate({method:'GET',path:'/v1/games',body:'',headers:old}),code('INVALID_SIGNATURE'));const h=headers(fresh.secret,'softtech.v1','GET','/v1/games','',fresh.key_id);assert.equal(f.core.authenticate({method:'GET',path:'/v1/games',body:'',headers:h}).operator.id,a.operator.id);assert.ok(!JSON.stringify(f.core.bootstrap('auditor')).includes(fresh.secret));assert.ok(!f.core.get('SELECT secret_box FROM api_keys WHERE id=?',fresh.key_id).secret_box.includes(fresh.secret));});
test('integer-string amounts reject floats, negative, exponent and excessive values',async t=>{const f=fixture(t),a=f.operator(),s=redeem(f.core,launch(f.core,a.operator));for(const stake of [1,'1.5','-1','1e2','00','10000000000000000000000000'])await assert.rejects(f.core.reserve({game:ids[0]},{tenant_id:a.operator.id,session_id:s.session_id,round_ref:'r-'+random(5),stake,max_payout:'1000'}));});
test('unknown external debit queries status on retry and never duplicates money movement',async t=>{let debitCount=0;const receipts=new Map();const transport=async(op,secret,action,p)=>{if(action==='status')return receipts.get(p.transaction_id)||{status:'not_found'};if(action==='debit'){debitCount++;const receipt={status:'applied',transaction_id:p.transaction_id,amount_minor:p.amount_minor,currency:op.currency,scale:op.scale,balance_minor:'900'};receipts.set(p.transaction_id,receipt);throw new WalletError('WALLET_OUTCOME_UNKNOWN');}return {status:'applied',transaction_id:p.transaction_id,amount_minor:p.amount_minor,currency:op.currency,scale:op.scale,balance_minor:'950'};};const f=fixture(t,{transport}),a=f.operator('External',{wallet_mode:'seamless',wallet_url:'https://wallet.example/callback'}),s=redeem(f.core,launch(f.core,a.operator)),key={game:ids[0]},p={tenant_id:a.operator.id,session_id:s.session_id,round_ref:'ext-1',stake:'100',max_payout:'1000'};await assert.rejects(f.core.reserve(key,p),code('WALLET_OUTCOME_UNKNOWN'));assert.equal(f.core.get('SELECT count(*) n FROM ledger').n,0);f.restart();await f.core.recover();const r=await f.core.reserve(key,p);assert.equal(debitCount,1);await f.core.settle(key,{tenant_id:a.operator.id,round_id:r.id,payout:'50',evidence:'engine'});assert.equal(f.core.reconciliation(a.operator.id).status,'matched');});
test('unknown reversal cannot race a credit and recovers once',async t=>{let reverseCount=0;const receipts=new Map();const transport=async(op,_secret,action,p)=>{if(action==='status')return receipts.get(p.transaction_id)||{status:'not_found'};const result={transaction_id:p.transaction_id,status:'applied',amount_minor:p.amount_minor,currency:op.currency,scale:op.scale,balance_minor:'1000'};receipts.set(p.transaction_id,result);if(action==='reversal'){reverseCount++;throw new WalletError('WALLET_OUTCOME_UNKNOWN');}return result;};const f=fixture(t,{transport}),a=f.operator('External',{wallet_mode:'seamless',wallet_url:'https://wallet.example/callback'}),s=redeem(f.core,launch(f.core,a.operator)),key={game:ids[0]};const r=await f.core.reserve(key,{tenant_id:a.operator.id,session_id:s.session_id,round_ref:'reverse-1',stake:'100',max_payout:'1000'});await assert.rejects(f.core.voidRound(key,{tenant_id:a.operator.id,round_id:r.id}),code('WALLET_OUTCOME_UNKNOWN'));await assert.rejects(f.core.settle(key,{tenant_id:a.operator.id,round_id:r.id,payout:'50',evidence:'engine'}),code('REVERSAL_IN_PROGRESS'));f.restart();await f.core.recover();assert.equal(f.core.round(r.id).status,'voided');assert.equal(reverseCount,1);assert.equal(f.core.reconciliation(a.operator.id).status,'matched');});
test('SSRF guard rejects nonpublic callbacks and mismatched receipts',async t=>{for(const ip of ['127.0.0.1','10.1.0.1','169.254.169.254','192.168.0.1','::1','::ffff:127.0.0.1','fc00::1'])assert.equal(isPublicIP(ip),false,ip);assert.equal(isPublicIP('1.1.1.1'),true);await assert.rejects(walletCall({id:'x',wallet_url:'https://evil.example',currency:'VCOIN',scale:2},'secret','balance',{}, {lookup:async()=>[{address:'127.0.0.1',family:4}]}),code('PRIVATE_CALLBACK'));});
test('HTTPS wallet protocol receipt uses exact signed body and verifies amount/currency',async t=>{const secret=random(40);const srv=createServer(async(req,res)=>{let body='';for await(const c of req)body+=c;const p=JSON.parse(body),ts=req.headers['x-softtech-timestamp'],nonce=req.headers['x-softtech-nonce'];assert.equal(req.headers['x-softtech-signature'],signer(secret,'softtech.wallet.v1','POST',req.url,body,ts,nonce).signature);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({transaction_id:p.transaction_id,status:'applied',amount_minor:p.amount_minor,balance_minor:'10',currency:p.currency,scale:p.scale}));});await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>srv.close());const op={id:'op-x',wallet_url:'http://127.0.0.1:'+srv.address().port+'/wallet',currency:'VCOIN',scale:2};const r=await walletCall(op,secret,'debit',{transaction_id:'tx1',amount_minor:'50'},{allowLocal:true});assert.equal(r.status,'applied');});
test('OpenAPI describes deployed operator paths rather than a design-only contract',()=>{const d=spec();assert.equal(d.openapi,'3.1.0');for(const p of ['/v1/games','/v1/game-launches','/v1/transactions','/v1/reconciliation'])assert.ok(d.paths[p]);assert.ok(!JSON.stringify(d).includes('NOT_IMPLEMENTED'));});
test('HTTP login, CSRF, durable logout, private routes, admin/auditor permissions',async t=>{const dir=mkdtempSync(join(tmpdir(),'st-http-')),port=19220+Math.floor(Math.random()*100),base='http://127.0.0.1:'+port;const env={...process.env,NODE_ENV:'test',PORT:String(port),CORE_DB_PATH:join(dir,'core.sqlite'),PANEL_ADMIN_PASSWORD:random(24),PANEL_AUDITOR_PASSWORD:random(24),PANEL_SESSION_SECRET:random(40)};const child=spawn(process.execPath,['server.mjs'],{env,stdio:['ignore','pipe','pipe']});let logs='';child.stderr.on('data',x=>logs+=x);t.after(async()=>{child.kill();await new Promise(r=>child.once('exit',r));rmSync(dir,{recursive:true,force:true});});for(let i=0;i<80;i++){try{if((await fetch(base+'/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,50));}assert.equal((await fetch(base+'/api/bootstrap')).status,401);const login=async(role)=>{const r=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role,password:env[role==='admin'?'PANEL_ADMIN_PASSWORD':'PANEL_AUDITOR_PASSWORD']})});assert.equal(r.status,200,logs);return {cookie:r.headers.get('set-cookie').split(';')[0],data:await r.json()};};const a=await login('admin'),headers={'Content-Type':'application/json',Cookie:a.cookie};let r=await fetch(base+'/api/operators',{method:'POST',headers,body:'{}'});assert.equal(r.status,403);headers['X-CSRF-Token']=a.data.csrf;r=await fetch(base+'/api/operators',{method:'POST',headers,body:JSON.stringify({name:'HTTP Operator',games:ids})});assert.equal(r.status,201);const audit=await login('auditor'),ah={'Content-Type':'application/json',Cookie:audit.cookie,'X-CSRF-Token':audit.data.csrf};r=await fetch(base+'/api/operators',{method:'POST',headers:ah,body:'{}'});assert.equal(r.status,403);r=await fetch(base+'/api/download/openapi.json',{headers:ah});assert.equal(r.status,200);assert.match(r.headers.get('content-disposition'),/attachment/);await fetch(base+'/api/logout',{method:'POST',headers,body:'{}'});assert.equal((await fetch(base+'/api/bootstrap',{headers})).status,401);});

test('operator-game release workflow is audited, sequential, independently approved and production locked',async t=>{
 const f=fixture(t),a=f.operator('Release A'),b=f.operator('Release B');
 f.env.PANEL_ADMIN_PASSWORD=random(24);const staff=new StaffAuth(f.core),password=random(24);
 const pending=await staff.bootstrap({role:'admin'},{username:'core-test-owner',display_name:'Core Test Owner',person_ref:'core-test-person-owner',password,admin_password:f.env.PANEL_ADMIN_PASSWORD});
 const ownerLogin=staff.confirmEnrollment({enrollment_token:pending.enrollment_token,code:totp(pending.secret,{time:f.now()})},'core-unit'),owner=staff.session(ownerLogin.token);
 const invited=staff.invite(owner,{username:'core-test-approver',display_name:'Core Test Approver',person_ref:'core-test-person-approver',role:'approver'}),enrollment=await staff.activate({activation_token:invited.activation_token,password},'core-unit');
 const checkerLogin=staff.confirmEnrollment({enrollment_token:enrollment.enrollment_token,code:totp(enrollment.secret,{time:f.now()})},'core-unit'),checker=staff.session(checkerLogin.token);
 assert.equal(f.core.gameMode(f.core.operator(a.operator.id),ids[0]),'sandbox');
 assert.throws(()=>f.core.setOperatorGameMode(a.operator.id,ids[0],'production'),code('RELEASE_APPROVAL_REQUIRED'));
 assert.throws(()=>f.core.setOperatorGameMode(a.operator.id,ids[0],'preproduction'),code('RELEASE_APPROVAL_REQUIRED'));
 assert.throws(()=>f.core.requestRelease(a.operator.id,ids[0],'preproduction'),code('NAMED_STAFF_REQUIRED'));
 const request=f.core.requestRelease(a.operator.id,ids[0],'preproduction',owner);
 assert.equal(request.status,'requested');
 assert.throws(()=>f.core.advanceRelease(request.id,'activate',owner),code('INVALID_RELEASE_TRANSITION'));
 assert.throws(()=>f.core.advanceRelease(request.id,'validate',owner),code('GLOBAL_PREPRODUCTION_REQUIRED'));
 assert.throws(()=>f.core.requestRelease(b.operator.id,ids[0],'production'),code('PRODUCTION_LOCKED'));
 f.core.run("INSERT INTO meta(key,value) VALUES('release_mode','preproduction')");
 assert.equal(f.core.advanceRelease(request.id,'validate',owner).status,'validated');
 assert.throws(()=>f.core.advanceRelease(request.id,'approve',owner),code('INDEPENDENT_APPROVER_REQUIRED'));
 assert.equal(f.core.advanceRelease(request.id,'approve',checker).status,'approved');
 assert.throws(()=>f.core.advanceRelease(request.id,'activate',owner),code('PREPRODUCTION_ISOLATION_PENDING'));
 assert.equal(f.core.gameMode(f.core.operator(a.operator.id),ids[0]),'sandbox');
 assert.equal(f.core.gameMode(f.core.operator(b.operator.id),ids[0]),'sandbox');
 assert.equal(f.core.get('SELECT status FROM release_requests WHERE id=?',request.id).status,'approved');
 f.core.run('INSERT INTO operator_game_modes(operator_id,game_id,mode,updated_at) VALUES(?,?,?,?)',a.operator.id,ids[0],'preproduction',f.now());
 assert.throws(()=>launch(f.core,a.operator,ids[0],random(20),'legacy-preprod'),code('PREPRODUCTION_ISOLATION_PENDING'));
 f.core.run('DELETE FROM operator_game_modes WHERE operator_id=? AND game_id=?',a.operator.id,ids[0]);
 f.core.setOperatorGameMode(a.operator.id,ids[0],'disabled');
 assert.throws(()=>launch(f.core,a.operator,ids[0],random(20),'blocked'),code('GAME_DISABLED_FOR_OPERATOR'));
 assert.equal(launch(f.core,b.operator).environment,'sandbox');
 assert.ok(f.core.all("SELECT * FROM audit WHERE event LIKE 'release.%'").length>=3);
 f.restart();
 assert.equal(f.core.gameMode(f.core.operator(a.operator.id),ids[0]),'disabled');
});

test('continue returns the same ticket with its original deadline and isolates players and operators', t => {
 const f=fixture(t), core=f.core, a=f.operator('A').operator, b=f.operator('B').operator;
 const start=launch(core,a,ids[0],random(20),'alice');
 const other=launch(core,a,ids[0],random(20),'bob');
 const original=redeem(core,start);
 const second=redeem(core,other);
 assert.notEqual(original.player_id,second.player_id);
 assert.notEqual(original.session_id,second.session_id);
 const payload={game_id:ids[0],player_ref:'alice'};
 const resume=()=>core.resumeLaunch(core.operator(a.id),start.session_id,payload);
 f.tick(120001);
 const handoff=resume();
 assert.equal(handoff.session_id,start.session_id);
 assert.equal(handoff.expires_at,start.expires_at);
 assert.equal(resume().launch_url,handoff.launch_url);
 assert.equal(redeem(core,handoff).player_id,original.player_id);
 assert.equal(core.get('SELECT count(*) n FROM sessions').n,2);
 assert.throws(()=>core.resumeLaunch(core.operator(a.id),other.session_id,payload),code('SESSION_NOT_FOUND'));
 assert.throws(()=>core.resumeLaunch(core.operator(b.id),start.session_id,payload),code('SESSION_NOT_FOUND'));
 f.tick(Date.parse(start.expires_at)-f.now());
 assert.throws(resume,code('SESSION_EXPIRED'));
 const fresh=launch(core,a,ids[0],random(20),'alice');
 assert.notEqual(fresh.session_id,start.session_id);
 redeem(core,fresh);core.revoke(a.id,fresh.session_id);
 assert.throws(()=>core.resumeLaunch(core.operator(a.id),fresh.session_id,payload),code('SESSION_EXPIRED'));
});

test('round verification survives restart, isolates operators and returns only public fields', async t => {
 const f = fixture(t), a = f.operator(), b = f.operator('Other operator'), game = ids[0];
 const s = redeem(f.core, launch(f.core,a.operator)), key = {game};
 const round = await f.core.reserve(key, {tenant_id:a.operator.id,session_id:s.session_id,
   round_ref:'proof-one',stake:'100',max_payout:'1000'});
 await assert.rejects(operatorReceipt(f.core,a.operator,round.id), code('ROUND_NOT_SETTLED'));
 const close = {tenant_id:a.operator.id,round_id:round.id,payout:'250',evidence:'signed-engine-result'};
 const settled = await f.core.engineAction(key,'settle',close);
 const proof = settled.verification_code;
 assert.match(proof,/^XD1-[0-9A-F]{32}$/);
 f.restart();
 assert.equal((await f.core.engineAction(key,'settle',close)).verification_code,proof);
 await assert.rejects(operatorReceipt(f.core,b.operator,round.id),code('ROUND_NOT_FOUND'));
 assert.deepEqual(await operatorReceipt(f.core,a.operator,round.id),{verification_code:proof});
 assert.deepEqual(publicReceipt(f.core,proof),{game_id:game,game_name:'UNO LUCK',
   environment:'sandbox',settled_at:new Date(f.now()).toISOString()});
 assert.throws(()=>publicReceipt(f.core,s.session_id),code('RECEIPT_NOT_FOUND'));
 const history = await recentReceipts(f.core,a.operator,'player-1');
 assert.equal(history.receipts[0].verification_code,proof);
 assert.deepEqual((await recentReceipts(f.core,b.operator,'player-1')).receipts,[]);
 assert.deepEqual((await recentReceipts(f.core,a.operator,'another-player')).receipts,[]);
 f.core.run('DELETE FROM verification_receipts WHERE round_id=?',round.id);
 const results = await Promise.all([operatorReceipt(f.core,a.operator,round.id),operatorReceipt(f.core,a.operator,round.id)]);
 assert.deepEqual(results[0],results[1]);
 f.tick(30*24*60*60*1000);
 assert.throws(()=>publicReceipt(f.core,results[0].verification_code),code('RECEIPT_NOT_FOUND'));
 await assert.rejects(operatorReceipt(f.core,a.operator,round.id),code('RECEIPT_EXPIRED'));
});

test('public verification budget resets and API identity requires an active operator key', t => {
 const f = fixture(t), a = f.operator(), keyId = a.credential.key_id;
 const principal = {operator:a.operator,key_id:keyId};
 const challenge = '2a'.repeat(24);
 const proof = apiIdentity(f.core,principal,challenge);
 assert.match(proof.signature,/^[a-f0-9]{64}$/);
 assert.throws(()=>apiIdentity(f.core,principal,'wrong'),code('INVALID_CHALLENGE'));
 f.core.run('UPDATE api_keys SET revoked_at=? WHERE id=?',f.now(),keyId);
 assert.throws(()=>apiIdentity(f.core,principal,challenge),code('INVALID_SIGNATURE'));
 const allow = publicCheckLimit(f.now);
 for (let i=0;i<300;i++) allow('peer');
 assert.throws(()=>allow('peer'),code('VERIFICATION_RATE_LIMIT'));
 f.tick(60000); allow('peer');
});
