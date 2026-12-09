import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
import {WeTubeCoins} from './wetube-coins.mjs';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {ReferenceWallet,WalletFault} from './wallet.mjs';
import {createGameZone} from './game-zone.mjs';
import {createCredentialStore} from './operator-credentials.mjs';
import {createSandboxAdapter} from './operator-adapter.mjs';
import {platformHealth} from './native-volume.mjs';
const bodyLimit=65536;
async function body(req){let size=0;const parts=[];for await(const chunk of req){size+=chunk.length;if(size>bodyLimit)throw new WalletFault(413,'BODY_TOO_LARGE');parts.push(chunk);}return Buffer.concat(parts).toString('utf8');}
function json(raw){try{const p=JSON.parse(raw);if(!p||typeof p!=='object'||Array.isArray(p))throw Error();return p;}catch{throw new WalletFault(400,'INVALID_JSON');}}
const send=(res,status,data)=>{res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(data));};
export function createWalletServer({env=process.env,clock=Date.now,coinPool}={}){
 const wallet=new ReferenceWallet({env,clock});const rate=new Map();const processBootId=randomUUID();
 if(env.WALLET_PILOT_OPERATOR_ID){
  try{
   wallet.provisionSandboxPilot({operator_id:env.WALLET_PILOT_OPERATOR_ID,callback_secret:env.WALLET_PILOT_CALLBACK_SECRET,
    currency:env.WALLET_PILOT_CURRENCY,scale:/^[0-8]$/.test(env.WALLET_PILOT_SCALE??'')?Number(env.WALLET_PILOT_SCALE):null,
    player_ref:env.WALLET_PILOT_PLAYER_REF,opening_minor:env.WALLET_PILOT_OPENING_MINOR});
  }catch(error){wallet.close();throw error;}
 }
 const credentials=env.WETUBE_ADAPTER_TOKEN ? createCredentialStore(env,wallet) : null;
 const pool=coinPool ?? (credentials && env.WALLET_ENVIRONMENT==='sandbox' && env.WETUBE_GAME_COIN_DATABASE_URL ?
    new (require('pg').Pool)({connectionString:env.WETUBE_GAME_COIN_DATABASE_URL,max:4,connectionTimeoutMillis:5000,statement_timeout:10000}) : null);
 const nativeCoins=pool ? new WeTubeCoins(pool) : null;
 const zone=credentials ? createGameZone(wallet,credentials,env,nativeCoins) : null;
 async function performGameCallback(op,action,p) {
   if(p.operator_id!==op.id) throw new WalletFault(403,'OPERATOR_MISMATCH');
   if(p.currency!==op.currency || p.scale!==op.scale) throw new WalletFault(422,'CURRENCY_MISMATCH');
   const viewer=wallet.get('SELECT viewer_id FROM wetube_pilot_viewer WHERE operator=? AND player_ref=?',op.id,p.player_ref);
   if(!viewer && p.player_ref!==env.WALLET_PILOT_PLAYER_REF) throw new WalletFault(403,'PLAYER_BINDING_REQUIRED');
   // Historic reference-wallet rounds stay on their original ledger across the cutover.
   const oldId=typeof p.transaction_id==='string' && wallet.get('SELECT 1 FROM transactions WHERE operator_id=? AND id=?',op.id,p.transaction_id);
   const oldRound=typeof p.round_id==='string' && wallet.get('SELECT 1 FROM transactions WHERE operator_id=? AND round_id=?',op.id,p.round_id);
   if(action!=='balance' && (oldId || (action!=='status' && oldRound))) return wallet.durable(()=>wallet.perform(op,action,p));
   const source=zone.policy.current().coin_source;
   if(!source && !nativeCoins) return wallet.durable(()=>{
     if(zone.policy.current().coin_source) throw new WalletFault(409,'GAME_COIN_SOURCE_CHANGED');
     return wallet.perform(op,action,p);
   });
   if(!source) throw new WalletFault(409,'GAME_COIN_SOURCE_REQUIRED');
   if(!nativeCoins) throw new WalletFault(503,'WETUBE_COMMERCE_UNAVAILABLE');
   if(!viewer) throw new WalletFault(403,'PILOT_VIEWER_REQUIRED');
   const canReserve=action!=='debit' || !!wallet.get("SELECT 1 FROM wetube_viewer_sessions WHERE operator=? AND player_ref=? AND session_id=? AND revocation='active'",op.id,p.player_ref,p.session_id??'');
   try {return await nativeCoins.perform(action,p,viewer.viewer_id,source,canReserve);}
   catch(e){if(e instanceof WalletFault) throw e; throw new WalletFault(503,'WETUBE_COMMERCE_UNAVAILABLE');}
 }
 const adapter=createSandboxAdapter(env,undefined,credentials,zone);
 const server=http.createServer(async(req,res)=>{
  try{
   const u=new URL(req.url,'http://wallet'),pathname=u.pathname;
   if(req.method==='GET'&&pathname==='/health'){const volume=platformHealth(env);send(res,200,{ok:true,service:'softtech-reference-wallet',classification:'internal-test-reference',production_enabled:false,identity:wallet.identity,platform_deployment_id:volume.platform_deployment_id,persistent_volume:volume.native_volume,source_commit:env.RAILWAY_GIT_COMMIT_SHA||env.SOURCE_COMMIT||null,process_boot_id:processBootId,uptime_seconds:Math.floor(process.uptime()),memory_rss_bytes:process.memoryUsage().rss,cpu_usage_microseconds:process.cpuUsage(),durable_journal:wallet.journal.status(),sqlite_writes:wallet.writeMetrics});return;}
   if(u.search)throw new WalletFault(400,'QUERY_NOT_ALLOWED');
   const ip=req.socket.remoteAddress||'unknown',now=clock(),bucket=rate.get(ip)||{t:now,n:0};if(now-bucket.t>60000){bucket.t=now;bucket.n=0;}bucket.n++;rate.set(ip,bucket);if(rate.size>10000)for(const [k,v]of rate)if(now-v.t>60000)rate.delete(k);if(bucket.n>120000)throw new WalletFault(429,'RATE_LIMITED');
   if (zone && pathname.startsWith('/integration/workspace/')) {
    credentials.authorize(req.headers.authorization);
    const actor=req.headers['x-wetube-actor'];
    if(req.method!=='POST') throw new WalletFault(405,'METHOD_NOT_ALLOWED');
    const data=json(await body(req));
    if(pathname==='/integration/workspace/access') {send(res,200,zone.access(actor));return;}
    if(pathname==='/integration/workspace/read') {
     const report=await zone.read(actor,data.view,data.filters??{});
     if(data.export===true) await zone.exported(actor,data.view);
     send(res,200,report);return;
    }
    if(pathname==='/integration/workspace/change') {send(res,200,await zone.change(actor,data.action,data.input??{}));return;}
    throw new WalletFault(404,'NOT_FOUND');
   }
   if (credentials && ['/integration/credentials', '/integration/credentials/test'].includes(pathname)) {
    credentials.authorize(req.headers.authorization);
    const actor=req.headers['x-wetube-actor'];zone.requireConnection(actor);
    if (req.method === 'GET' && pathname === '/integration/credentials') {send(res,200,credentials.status());return;}
    const persist = req.method === 'PUT' && pathname === '/integration/credentials';
    if (!persist && !(req.method === 'POST' && pathname === '/integration/credentials/test')) throw new WalletFault(405,'METHOD_NOT_ALLOWED');
    send(res,200,await credentials.apply({...json(await body(req)),actor},persist));return;
   }
   if(adapter && pathname.startsWith('/operator/')){
    adapter.authorize(req.headers.authorization);
    if(req.method==='POST' && pathname==='/operator/bind-viewer'){send(res,200,await zone.bindViewer(json(await body(req))));return;}
    if(req.method==='POST' && pathname==='/operator/logout'){
     const p=json(await body(req)),result=await zone.revokeViewer(p.player_ref,p.login_id);
     send(res,result.pending?202:200,result);return;
    }
    if(req.method==='POST' && pathname==='/operator/round-history'){
      send(res,200,await adapter.roundHistory(json(await body(req))));return;
    }
    if(req.method==='GET' && pathname==='/operator/games'){send(res,200,{games:(await adapter.games()).map(g=>({id:g.id,name:g.name}))});return;}
    if(req.method==='POST' && ['/operator/current-session','/operator/resume'].includes(pathname)){
      send(res,200,await adapter.continuation(json(await body(req)),pathname==='/operator/resume'));return;
    }
    if(req.method==='POST' && pathname==='/operator/launch'){const launch=await adapter.launch(json(await body(req)),req.headers['idempotency-key']);send(res,200,launch);return;}
    throw new WalletFault(404,'NOT_FOUND');
   }
   if(pathname.startsWith('/admin/')){
    wallet.admin(String(req.headers.authorization||'').replace(/^Bearer /,''));
    if(adapter && req.method==='GET' && pathname==='/admin/provider-schema'){send(res,200,await adapter.schema());return;}
    if(adapter && req.method==='POST' && pathname==='/admin/invoice-basis'){send(res,200,await adapter.invoiceBasis(json(await body(req))));return;}
    if(req.method==='GET'&&/^\/admin\/operators\/[^/]+\/report$/.test(pathname)){send(res,200,wallet.report(decodeURIComponent(pathname.split('/')[3])));return;}
    if(req.method!=='POST')throw new WalletFault(405,'METHOD_NOT_ALLOWED');const p=json(await body(req));
    if(pathname==='/admin/operators'){send(res,201,await wallet.durable(()=>wallet.register(p)));return;}
    if(pathname==='/admin/accounts'){send(res,200,await wallet.durable(()=>wallet.seed(p)));return;}
    if(pathname==='/admin/faults'){send(res,201,await wallet.durable(()=>wallet.setFault(p)));return;}
    if(pathname==='/admin/faults/clear'){send(res,200,await wallet.durable(()=>wallet.clearFaults(p.operator_id)));return;}
    if(pathname==='/admin/report'){send(res,200,wallet.report(p.operator_id,{limit:p.limit,offset:p.offset,includeReconciliation:p.include_reconciliation!==false}));return;}
    throw new WalletFault(404,'NOT_FOUND');
   }
   const action=pathname.match(/^\/wallet\/(balance|debit|credit|reversal|status)$/)?.[1];if(!action||req.method!=='POST')throw new WalletFault(404,'NOT_FOUND');
   const raw=await body(req);let p,parseError;
   try{p=json(raw);}catch(error){parseError=error;}
   // Authentication has its own durable boundary. Even invalid JSON/business
   // payloads consume a valid nonce, and cannot roll it back in the next phase.
   const {op,fault}=await wallet.durable(()=>{const op=wallet.authenticate(req.method,pathname,raw,req.headers);return {op,fault:parseError?null:wallet.takeFault(op.id,action)};});
   if(parseError)throw parseError;
   if(fault?.kind==='before_disconnect'){req.socket.destroy();return;}
   if(fault?.kind==='network_partition'){send(res,503,{error:'TEST_NETWORK_PARTITION'});return;}
   if(fault?.kind==='before_timeout'){await new Promise(r=>setTimeout(r,fault.delay_ms));if(req.destroyed)return;}
   if(fault?.kind==='pending_once'){send(res,200,{transaction_id:p.transaction_id,status:'pending',currency:op.currency,scale:op.scale});return;}
   // These business actions only SELECT. The awaited authentication above has
   // already committed the nonce and fault selection; synchronous reads now see
   // committed state without a second writer admission. Mutations stay durable.
   const perform=()=>wallet.perform(op,action,p,{reject:fault?.kind==='reject'});
   const receipt=zone && op.id===env.XDPLAY_OPERATOR_ID
     ? await performGameCallback(op,action,p)
     : action==='balance'||action==='status'?perform():await wallet.durable(perform);
   if(fault?.kind==='after_disconnect'){req.socket.destroy();return;}
   if(fault?.kind==='after_timeout')await new Promise(r=>setTimeout(r,fault.delay_ms));
   if(!res.destroyed)send(res,200,receipt);
  }catch(e){if(!res.destroyed)send(res,e instanceof WalletFault?e.status:500,{error:e instanceof WalletFault?e.code:'INTERNAL_ERROR'});}
 });
 server.headersTimeout=10000;server.requestTimeout=15000;server.keepAliveTimeout=5000;
 const recovery=zone?setInterval(()=>{void zone.recoverRevocations().catch(()=>{});},30000):null;
 recovery?.unref();
 server.on('close',()=>{if(recovery)clearInterval(recovery);if(pool && !coinPool)void pool.end();wallet.close();});return {server,wallet};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const {server}=createWalletServer();server.listen(Number(process.env.PORT||8080),'0.0.0.0',()=>console.log('reference-wallet.ready',JSON.stringify({environment:process.env.WALLET_ENVIRONMENT,production_enabled:false})));for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>server.close(()=>process.exit(0)));}
