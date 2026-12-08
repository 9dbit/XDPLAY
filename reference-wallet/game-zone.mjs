import {createCoinPolicy} from './wetube-coins.mjs';
import {randomUUID} from 'node:crypto';
import {canonical, closedPeriod, comparePeriod, fault, iso, metrics, sha, walletEntries} from './game-zone-finance.mjs';

const views = {
  overview:['ops','finance','auditor'],connection:['integration'],games:['integration','ops'],sessions:['ops','support'],
  rounds:['ops','support','finance','wallet','auditor'],transactions:['wallet','finance','auditor'],usage:['ops','finance','auditor'],
  'win-loss':['ops','finance','support','auditor'],currencies:['integration','finance','auditor'],
  contracts:['integration','finance','approver','auditor'],reconciliation:['finance','wallet','approver','auditor'],
  billing:['finance','approver','auditor'],operations:['integration','ops','auditor'],
};
const rights = {
  publish:['integration'],revoke:['revoker'],compare:['finance','wallet'],review:['approver'],
  annotate:['finance','wallet'],contract:['finance'],coin_source:['finance'],currency:['finance'],invoice:['finance'],export:['exporter'],
};
const expectedSchema='727df552588747ef9ef174a73a7a246d30956d21d230cc2c80bc5b09c45f1636';
const uuid = value => typeof value==='string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value);
const reference = value => typeof value==='string' && /^[\w:-]{1,160}$/.test(value);
const subset=(row,keys)=>Object.fromEntries(keys.map(key=>[key,row[key]??null]));
const columns=(value)=>value.split(' ');
const section=(title,keys,rows)=>({title,columns:columns(keys),rows:rows.map(row=>subset(row,columns(keys)))});
const noteRequired = value => {if (typeof value!=='string'||value.trim().length<3||value.length>240) fault(422,'REASON_REQUIRED');return value.trim();};
const match = (rows,filters) => rows.filter(row=>['game_id','player_ref','session_id','round_id','transaction_id','status'].every(k=>!filters[k] || String(row[k]??'')===filters[k]));
function reportColumns(rows) {
  return section('Ronde terverifikasi','round_id game_id session_id player_ref finished_at stake_minor payout_minor reserve_reference settlement_reference',rows);
}
async function listProvider(read,operator) {
  let offset=0, previous,first; const result=new Map();
  while (offset<=10000) {
    const page=await read({limit:200,offset});
    if(!Array.isArray(page.data)||page.data.length>200||page.pagination?.offset!==offset) fault(502,'INCOMPLETE_PROVIDER_PAGE');
    if (previous && page.data[0]?.id!==previous) fault(409,'PROVIDER_PAGE_CHANGED');
    for(const row of page.data) {
      if(!reference(row.id)||row.operator_id!==operator) fault(502,'PROVIDER_ROW_SCOPE');
      result.set(row.id,row);
    }
    if(offset===0) first=page.data[0]?.id;
    if(page.data.length<200) {
      if(offset>0 && (await read({limit:1,offset:0})).data?.[0]?.id!==first) fault(409,'PROVIDER_PAGE_CHANGED');
      return [...result.values()];
    }
    previous=page.data.at(-1).id; offset+=199;
  }
  fault(422,'PROVIDER_PAGE_LIMIT');
}

export function createGameZone(wallet,credentials,env,nativeCoins=null) {
  const op=env.XDPLAY_OPERATOR_ID;
  const policy=createCoinPolicy(wallet,op,env.WALLET_PILOT_CURRENCY,Number(env.WALLET_PILOT_SCALE));
  const nativeEntries=async()=>{
    if (!policy.current().coin_source) return [];
    if (!nativeCoins) fault(503,'WETUBE_COMMERCE_UNAVAILABLE');
    return nativeCoins.entries(op);
  };
  const config=JSON.parse(env.WETUBE_GAME_ZONE_STAFF??'{}');
  if(!config || Array.isArray(config) || typeof config!=='object') throw Error('Invalid Game Zone staff configuration');
  wallet.db.exec(`
    CREATE TABLE IF NOT EXISTS wetube_publication(operator TEXT,game TEXT,shown INTEGER,PRIMARY KEY(operator,game));
    CREATE TABLE IF NOT EXISTS wetube_runs(id TEXT PRIMARY KEY,operator TEXT,start TEXT,end TEXT,actor TEXT,
      created_at INTEGER,signature TEXT,payload TEXT,UNIQUE(operator,start,end,signature));
    CREATE TABLE IF NOT EXISTS wetube_reviews(run TEXT PRIMARY KEY,actor TEXT,at INTEGER,reason TEXT);
    CREATE TABLE IF NOT EXISTS wetube_comments(id TEXT PRIMARY KEY,operator TEXT,run TEXT,object_ref TEXT,actor TEXT,at INTEGER,reason TEXT);
    CREATE TABLE IF NOT EXISTS wetube_records(operator TEXT,kind TEXT,record_key TEXT,revision INTEGER,actor TEXT,at INTEGER,payload TEXT,
      PRIMARY KEY(operator,kind,record_key,revision));
    CREATE TABLE IF NOT EXISTS wetube_pilot_viewer(operator TEXT, player_ref TEXT, viewer_id TEXT, created_at INTEGER,
      PRIMARY KEY(operator,player_ref), UNIQUE(operator,viewer_id));
    CREATE TABLE IF NOT EXISTS wetube_closed_logins(operator TEXT, player_ref TEXT, login_id TEXT,
      PRIMARY KEY(operator,player_ref,login_id));
    CREATE TABLE IF NOT EXISTS wetube_known_logins(operator TEXT, player_ref TEXT, login_id TEXT,
      PRIMARY KEY(operator,player_ref,login_id));
    CREATE TABLE IF NOT EXISTS wetube_logout_cutoff(operator TEXT, player_ref TEXT, through_second INTEGER,
      PRIMARY KEY(operator,player_ref));
    CREATE TABLE IF NOT EXISTS wetube_launch_intents(operator TEXT,action_key TEXT,player_ref TEXT,game_id TEXT,return_url TEXT,
      invalidated INTEGER DEFAULT 0,session_id TEXT,created_at INTEGER,login_id TEXT,PRIMARY KEY(operator,action_key));
    CREATE TABLE IF NOT EXISTS wetube_viewer_sessions(operator TEXT,player_ref TEXT,session_id TEXT,created_at INTEGER,revocation TEXT DEFAULT 'active',
      PRIMARY KEY(operator,session_id));
  `);
  if (!wallet.all('PRAGMA table_info(wetube_launch_intents)').some(col => col.name === 'login_id')) {
    wallet.db.exec('ALTER TABLE wetube_launch_intents ADD COLUMN login_id TEXT');
  }
  const allowed=(actor,roles)=>uuid(actor)&&Array.isArray(config[actor])&&config[actor].some(r=>roles.includes(r));
  function requireRole(actor,roles){if(!roles||!allowed(actor,roles)) fault(403,'GAME_ZONE_ROLE_REQUIRED');}
  const visible=game=>!wallet.get('SELECT 1 FROM wetube_publication WHERE operator=? AND game=? AND shown=0',op,game);
  const access=actor=>({
    menus:Object.keys(views).filter(k=>allowed(actor,views[k])),
    actions:Object.keys(rights).filter(k=>allowed(actor,rights[k]) && (k!=='currency' || !policy.current().currency_mode)),
  });
  const current=()=>credentials.current();
  const loginClosed = (player, login) => !!wallet.get(
    'SELECT 1 FROM wetube_closed_logins WHERE operator=? AND player_ref=? AND login_id=?', op, player, login
  );
  function bindViewer({player_ref,viewer_id,login_id,authenticated_at}) {
    const allocate = player_ref === undefined;
    if((allocate ? !uuid(login_id) : player_ref!==env.WALLET_PILOT_PLAYER_REF) || !uuid(viewer_id) ||
        (login_id!==undefined && (!uuid(login_id) || !Number.isSafeInteger(authenticated_at) || authenticated_at<1))) fault(422,'INVALID_PILOT_BINDING');
    return wallet.durable(()=>wallet.transaction(()=>{
      if (allocate) player_ref = wallet.get('SELECT player_ref FROM wetube_pilot_viewer WHERE operator=? AND viewer_id=?',op,viewer_id)?.player_ref ?? 'wt_'+randomUUID();
      const binding=wallet.get('SELECT viewer_id FROM wetube_pilot_viewer WHERE operator=? AND player_ref=?',op,player_ref);
      if(binding && binding.viewer_id!==viewer_id) fault(409,'VIEWER_ALREADY_BOUND');
      if(!binding) {
        wallet.run('INSERT INTO wetube_pilot_viewer VALUES(?,?,?,?)',op,player_ref,viewer_id,wallet.clock());
        if (allocate) wallet.run("INSERT OR IGNORE INTO accounts(operator_id,player_ref,balance_minor,seed_minor,created_at) VALUES(?,?,'0','0',?)",op,player_ref,wallet.clock());
        wallet.audit('game_zone.viewer_bound',op,{object:player_ref});
      }
      if (!login_id) return {bound:true};
      wallet.run('INSERT OR IGNORE INTO wetube_known_logins VALUES(?,?,?)',op,player_ref,login_id);
      const cutoff=wallet.get('SELECT through_second FROM wetube_logout_cutoff WHERE operator=? AND player_ref=?',op,player_ref);
      if(cutoff && authenticated_at<=cutoff.through_second) wallet.run('INSERT OR IGNORE INTO wetube_closed_logins VALUES(?,?,?)',op,player_ref,login_id);
      return {bound:true,closed:loginClosed(player_ref,login_id),...(allocate ? {player_ref} : {})};
    }));
  }
  function knownViewer(player,login) {
    return uuid(login) && !loginClosed(player,login) && !!wallet.get(
      'SELECT 1 FROM wetube_known_logins WHERE operator=? AND player_ref=? AND login_id=?',op,player,login);
  }
  function latestTicket(player,login) {
    if (!knownViewer(player,login)) return null;
    const intent = wallet.get('SELECT session_id,game_id,login_id,invalidated FROM wetube_launch_intents WHERE operator=? AND player_ref=? ORDER BY created_at DESC,rowid DESC LIMIT 1',op,player);
    return intent?.login_id === login && !intent.invalidated && intent.session_id ? intent : null;
  }
  function beginLaunch(player,game,key,url,login=null) {
    const source=policy.current().coin_source;
    if(source && !nativeCoins) fault(503,'WETUBE_COMMERCE_UNAVAILABLE');
    if(!source && nativeCoins) fault(409,'GAME_COIN_SOURCE_REQUIRED');
    return wallet.durable(()=>wallet.transaction(()=>{
      const bound=wallet.get('SELECT 1 FROM wetube_pilot_viewer WHERE operator=? AND player_ref=?',op,player);
      if(bound && !uuid(login)) fault(403,'PILOT_LOGIN_REQUIRED');
      if(login!==null && (!uuid(login) || !bound || loginClosed(player,login) ||
        !wallet.get('SELECT 1 FROM wetube_known_logins WHERE operator=? AND player_ref=? AND login_id=?',op,player,login))) fault(409,'SESSION_REVOKED');
      wallet.run('INSERT OR IGNORE INTO wetube_launch_intents(operator,action_key,player_ref,game_id,return_url,created_at,login_id) VALUES(?,?,?,?,?,?,?)',op,key,player,game,url,wallet.clock(),login);
      const row=wallet.get('SELECT * FROM wetube_launch_intents WHERE operator=? AND action_key=?',op,key);
      if(row.player_ref!==player || row.game_id!==game || row.return_url!==url || row.login_id!==login) fault(409,'IDEMPOTENCY_CONFLICT');
      if(row.invalidated) fault(409,'SESSION_REVOKED');
    }));
  }
  async function track(player,session,key) {
    if(!reference(session)||!session.startsWith('ss_')) fault(502,'INVALID_SESSION');
    return wallet.durable(()=>wallet.transaction(()=>{
      const intent=wallet.get('SELECT * FROM wetube_launch_intents WHERE operator=? AND action_key=?',op,key);
      if(!intent || intent.player_ref!==player || (intent.session_id && intent.session_id!==session)) fault(409,'LAUNCH_INTENT_CONFLICT');
      wallet.run('UPDATE wetube_launch_intents SET session_id=? WHERE operator=? AND action_key=?',session,op,key);
      wallet.run('INSERT OR IGNORE INTO wetube_viewer_sessions(operator,player_ref,session_id,created_at,revocation) VALUES(?,?,?,?,?)',op,player,session,wallet.clock(),intent.invalidated?'pending':'active');
      return !intent.invalidated;
    }));
  }
  async function revokeViewer(player,login=null) {
    if((player!==env.WALLET_PILOT_PLAYER_REF && !wallet.get('SELECT 1 FROM wetube_known_logins WHERE operator=? AND player_ref=? AND login_id=?',op,player,login)) || (login!==null && !uuid(login))) fault(403,'PILOT_PLAYER_REQUIRED');
    await wallet.durable(()=>wallet.transaction(()=>{
      if(login) {
        if(loginClosed(player,login)) return;
        wallet.run('INSERT OR IGNORE INTO wetube_closed_logins SELECT operator,player_ref,login_id FROM wetube_known_logins WHERE operator=? AND player_ref=?',op,player);
        wallet.run('INSERT OR IGNORE INTO wetube_closed_logins VALUES(?,?,?)',op,player,login);
        wallet.run(`INSERT INTO wetube_logout_cutoff VALUES(?,?,?) ON CONFLICT(operator,player_ref)
          DO UPDATE SET through_second=MAX(through_second,excluded.through_second)`,op,player,Math.floor(wallet.clock()/1000));
      }
      wallet.run('UPDATE wetube_launch_intents SET invalidated=1 WHERE operator=? AND player_ref=?',op,player);
      wallet.run("UPDATE wetube_viewer_sessions SET revocation='pending' WHERE operator=? AND player_ref=? AND revocation='active'",op,player);
    }));
    await recoverRevocations();
    const pending=wallet.get("SELECT 1 FROM wetube_viewer_sessions WHERE operator=? AND player_ref=? AND revocation='pending'",op,player)
      ||wallet.get('SELECT 1 FROM wetube_launch_intents WHERE operator=? AND player_ref=? AND invalidated=1 AND session_id IS NULL',op,player);
    return {revoked:!pending,pending:!!pending};
  }
  let recovering=false;
  async function recoverRevocations(){
    if(recovering) return;
    recovering=true;
    try{
      const unknown=wallet.all('SELECT * FROM wetube_launch_intents WHERE operator=? AND invalidated=1 AND session_id IS NULL LIMIT 25',op);
      for(const intent of unknown){
        try{
          const reply=await current().launch({game_id:intent.game_id,player_ref:intent.player_ref,return_url:intent.return_url},{idempotencyKey:intent.action_key});
          if(reply.operator_id===op && reply.game_id===intent.game_id) await track(intent.player_ref,reply.session_id,intent.action_key);
        }catch{/* Proses berikutnya memakai kunci yang sama. */}
      }
      const pending=wallet.all("SELECT session_id FROM wetube_viewer_sessions WHERE operator=? AND revocation='pending'",op);
      for(const {session_id} of pending){
        try{await current().revokeSession(session_id);}catch(e){if(e.status!==404)continue;}
        await wallet.durable(()=>wallet.run("UPDATE wetube_viewer_sessions SET revocation='revoked' WHERE operator=? AND session_id=?",op,session_id));
      }
    }finally{recovering=false;}
  }
  const recordHistory=kind=>wallet.all('SELECT record_key,revision,at,actor,payload FROM wetube_records WHERE operator=? AND kind=? ORDER BY at DESC,revision DESC',op,kind)
    .map(({payload,...r})=>({...r,...JSON.parse(payload),at:iso(r.at)}));
  function findRun(input) {
    if(input.run_id) return wallet.get('SELECT * FROM wetube_runs WHERE operator=? AND id=?',op,input.run_id);
    if(input.from||input.to){const p=closedPeriod(input,wallet.clock()); return wallet.get('SELECT * FROM wetube_runs WHERE operator=? AND start=? AND end=? ORDER BY rowid DESC LIMIT 1',op,p.from,p.to);}
    return wallet.get('SELECT * FROM wetube_runs WHERE operator=? ORDER BY rowid DESC LIMIT 1',op);
  }
  function audit(actor,event,object,reason) {wallet.audit('game_zone.'+event,op,{actor,object,reason});}
  async function change(actor,action,input) {
    requireRole(actor,rights[action]); const now=wallet.clock();
    if(action==='compare') {
      const data=await comparePeriod(wallet,current(),env,input,nativeEntries), p=data.report.period;
      const signature=sha([data.report.digest,data.report.exceptions,data.source,data.balance,data.exposure,data.voids]);
      return wallet.durable(()=>wallet.transaction(()=>{
        const id=randomUUID();
        wallet.run('INSERT OR IGNORE INTO wetube_runs VALUES(?,?,?,?,?,?,?,?)',id,op,p.from,p.to,actor,now,signature,JSON.stringify(data));
        const run=wallet.get('SELECT id FROM wetube_runs WHERE operator=? AND start=? AND end=? AND signature=?',op,p.from,p.to,signature);
        if(run.id===id) audit(actor,'compare',id,data.report.status);
        return {run_id:run.id,status:data.report.status};
      }));
    }
    const reason=noteRequired(input.reason);
    if(action==='revoke') {
      const s=await current().session(input.session_id);
      if(s.operator_id!==op||s.id!==input.session_id) fault(404,'SESSION_NOT_FOUND');
      await current().revokeSession(s.id);
      await wallet.durable(()=>audit(actor,'revoke',s.id,reason)); return {status:'revoked'};
    }
    return wallet.durable(()=>wallet.transaction(()=>{
      if(action==='currency' && policy.current().currency_mode==='existing') fault(409,'EXISTING_COIN_CURRENCY_ACTIVE');
      if(action==='coin_source') {
        const saved=policy.save(actor,input,reason);
        audit(actor,action,input.coin_source,reason);
        return saved;
      }
      if(action==='publish') {
        if(!reference(input.game_id)||typeof input.shown!=='boolean') fault(422,'INVALID_PUBLICATION');
        wallet.run('INSERT INTO wetube_publication VALUES(?,?,?) ON CONFLICT(operator,game) DO UPDATE SET shown=excluded.shown',op,input.game_id,Number(input.shown));
        audit(actor,action,input.game_id,reason);return {status:input.shown?'published':'hidden'};
      }
      if(action==='review'||action==='annotate') {
        if(!uuid(input.run_id)) fault(422,'INVALID_RUN');
        const run=findRun(input);if(!run) fault(404,'RUN_NOT_FOUND');
        const data=JSON.parse(run.payload);
        if(action==='review') {
          const latest=findRun({from:run.start,to:run.end});
          const invoices=recordHistory('invoice').filter(doc=>doc.from===run.start&&doc.to===run.end);
          const newest=invoices[0];
          if(newest && (newest.run_id!==run.id || newest.amount_minor!==data.report.totals.draft_fee_minor)) fault(409,'DOCUMENT_VARIANCE');
          if(latest?.id!==run.id || !['matched','no_activity'].includes(data.report.status) || run.actor===actor || data.report.payable!==false)
            fault(409,'REVIEW_BLOCKED');
          wallet.run('INSERT OR IGNORE INTO wetube_reviews VALUES(?,?,?,?)',run.id,actor,now,reason);
          audit(actor,action,run.id,reason); return {status:'reviewed_nonpayable'};
        }
        const ref=input.reference;
        if(!reference(ref)||!data.report.exceptions.some(x=>(x.reference??x.round_id??x.reason)===ref)) fault(422,'UNKNOWN_EXCEPTION');
        wallet.run('INSERT INTO wetube_comments VALUES(?,?,?,?,?,?,?)',randomUUID(),op,run.id,ref,actor,now,reason);
        audit(actor,action,run.id,reason);return {status:'recorded'};
      }
      if(!['currency','contract','invoice'].includes(action)) fault(422,'UNKNOWN_ACTION');
      const key=input.record_key;
      if(!reference(key)||!Number.isSafeInteger(input.revision)||input.revision<0||!/^([a-f0-9]{64})$/.test(input.document_sha256??''))
        fault(422,'INVALID_DOCUMENT');
      const url=URL.canParse(input.document_url)?new URL(input.document_url):fault(422,'INVALID_DOCUMENT');if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash) fault(422,'INVALID_DOCUMENT');
      const payload={reason,document_sha256:input.document_sha256,document_url:url.href,mode:'manual_sandbox',payable:false};
      const int=v=>typeof v==='string'&&/^(0|[1-9]\d{0,23})$/.test(v);
      if(action==='currency') {
        if(!int(input.numerator)||!int(input.denominator)||input.numerator==='0'||input.denominator==='0'||!/^[A-Z][A-Z0-9]{1,11}$/.test(input.currency??'')||
            !Number.isInteger(input.scale)||input.scale<0||input.scale>8||!['DOWN','HALF_UP'].includes(input.rounding)) fault(422,'INVALID_CURRENCY_MAPPING');
        Object.assign(payload,subset(input,['currency','scale','numerator','denominator','rounding']));
      }
      if(action==='contract') {
        if(!['gross_usage','net_consumption','purchase_revenue','fixed_usage'].includes(input.model)||!int(input.rate)) fault(422,'INVALID_CONTRACT');
        Object.assign(payload,subset(input,['model','rate']));
      }
      if(action==='invoice') {
        const run=findRun({run_id:input.run_id});if(!uuid(input.run_id)||!run) fault(422,'INVALID_RUN');
        const prior=recordHistory('invoice');
        const existing=prior.find(doc=>(doc.from===run.start&&doc.to===run.end&&doc.record_key!==key)||
          (doc.record_key===key&&(doc.from!==run.start||doc.to!==run.end)));
        if(wallet.get('SELECT 1 FROM wetube_reviews WHERE run=?',run.id)) fault(409,'RUN_ALREADY_REVIEWED');
        if(existing) fault(409,'RUN_ALREADY_ALLOCATED');
        if(!int(input.amount_minor)||input.currency!==env.WALLET_PILOT_CURRENCY) fault(422,'INVALID_INVOICE');
        const expected=JSON.parse(run.payload).report.totals.draft_fee_minor,delta=BigInt(input.amount_minor)-BigInt(expected);
        Object.assign(payload,subset(input,['run_id','amount_minor','currency']),{from:run.start,to:run.end,expected_minor:expected,
          variance_minor:String(delta),status:delta===0n?'document_received_nonpayable':'disputed_nonpayable'});
      }
      const last=wallet.get('SELECT max(revision) AS n FROM wetube_records WHERE operator=? AND kind=? AND record_key=?',op,action,key);
      if((last?.n??0)!==input.revision) fault(409,'STALE_REVISION');
      wallet.run('INSERT INTO wetube_records VALUES(?,?,?,?,?,?,?)',op,action,key,input.revision+1,actor,now,JSON.stringify(payload));
      audit(actor,action,key,reason); return {status:'recorded',revision:input.revision+1};
    }));
  }

  async function read(actor,view,input={}) {
    requireRole(actor,views[view]);
    const limited=allowed(actor,['support'])&&!allowed(actor,views[view].filter(role=>role!=='support'));
    if(limited && !input.player_ref && !input.session_id && !input.round_id) return {operator:op,environment:'sandbox',payable:false,
      as_of:iso(wallet.clock()),currency:env.WALLET_PILOT_CURRENCY,scale:Number(env.WALLET_PILOT_SCALE),source:'Pencarian Support',status:'scope_required',tables:[]};
    const result={operator:op,environment:'sandbox',payable:false,as_of:iso(wallet.clock()),source:'Wallet WeTube staging',
      status:'available',currency:env.WALLET_PILOT_CURRENCY,scale:Number(env.WALLET_PILOT_SCALE),tables:[]};
    const table=(title,keys,rows)=>result.tables.push(section(title,keys,rows));
    const api=current;
    if(view==='connection'||view==='operations') {
      if(view==='connection') {
        const schema=await api().schema(),digest=sha(canonical(schema));
        table('Onboarding','operator environment core_origin audience signature schema_version schema_digest status',[
          {operator:op,environment:'sandbox',core_origin:env.XDPLAY_CORE_ORIGIN,audience:env.XDPLAY_AUDIENCE,signature:'HMAC v2',schema_version:schema.info?.version,schema_digest:digest,status:digest===expectedSchema?'matched':'contract_changed'}]);
        table('Kontrak pilot','game_id return_url native_origin callback_path scopes',[
          {game_id:'uno-luck',return_url:env.WETUBE_GAME_ZONE_URL,native_origin:'https://uno-integration.up.railway.app',callback_path:'/wallet',scopes:'games:read, sessions:write, reports:read'}]);
      } else {
        const rows=wallet.all('SELECT event,detail_json,created_at FROM audit WHERE operator_id=? ORDER BY seq DESC LIMIT 1000',op).map(row=>{
          const d=JSON.parse(row.detail_json);return {event:row.event,at:iso(row.created_at),actor:d.actor,object:d.object??d.transaction_id??null,revision:d.revision,reason:d.reason};});
        table('Audit WeTube · 1.000 kejadian terbaru','at actor event object revision reason',rows);
        const check=await api().reconciliation();if(check.operator_id!==op) fault(502,'OPERATOR_MISMATCH');
        table('Pemeriksaan internal Core','status scope rounds_checked total_rounds',[check]);
      }
      return result;
    }
    if(view==='games') {
      const {games}=await api().games(); result.source='Katalog operator XDPLAY + publikasi WeTube';
      table('Game yang diberikan ke WeTube','game_id name operator_mode enabled maintenance health adapter_verified checked_at published',
        match(games.map(g=>({...g,game_id:g.id,published:visible(g.id),checked_at:g.checked_at?iso(g.checked_at):null})),input));
      return result;
    }
    if(view==='sessions'||view==='currencies') {
      if(view==='currencies') {
        table('Sumber koin untuk bermain','currency_mode coin_source revision commerce_connection', [
          {...policy.current(),commerce_connection:nativeCoins?'configured':'not_configured'}]);
        table('Riwayat sumber koin','revision currency_mode coin_source at actor reason',policy.history().map(r=>({...r,at:iso(r.at)})));
      }
      let list;
      try {
        list=input.session_id?[await api().session(input.session_id)]:await listProvider(options=>api().sessions(options),op);
      } catch(error) {
        if (view!=='currencies') throw error;
        result.status='provider_unavailable';
        result.source='Konfigurasi wallet WeTube';
        table('Riwayat kurs manual sandbox','record_key revision at currency scale numerator denominator rounding document_sha256',recordHistory('currency'));
        return result;
      }
      if(list.some(x=>x.operator_id!==op)) fault(502,'OPERATOR_MISMATCH');
      const mapping=new Map(wallet.all('SELECT session_id,player_ref FROM wetube_viewer_sessions WHERE operator=?',op).map(r=>[r.session_id,r.player_ref]));
      const rows=match(list.map(s=>({...s,session_id:s.id,player_ref:mapping.get(s.id)??null,created_at:iso(s.created_at),expires_at:iso(s.expires_at),last_seen_at:s.last_seen_at?iso(s.last_seen_at):null})),input);
      result.source='Sesi operator XDPLAY + pemetaan wallet WeTube';
      if(view==='sessions') table('Sesi pemain',limited?'session_id game_id player_ref status created_at expires_at':'session_id game_id player_ref xdplay_player_id player_fingerprint status currency scale created_at last_seen_at expires_at',rows);
      else {
        table('Snapshot mata uang per sesi','session_id game_id currency scale display_version display_mapping',rows.map(s=>({...s,display_version:s.currency_display?.version,display_mapping:s.currency_display?JSON.stringify(s.currency_display):null})));
        table('Riwayat kurs manual sandbox','record_key revision at currency scale numerator denominator rounding document_sha256',recordHistory('currency'));
      }
      return result;
    }
    if(view==='transactions'||view==='rounds') {
      const ledger=[...walletEntries(wallet,op),...await nativeEntries()], entries=match(ledger.map(r=>({...r,created_at:iso(r.created_at)})),input);
      if(view==='transactions') {
        const accounts=wallet.all('SELECT player_ref,balance_minor,seed_minor FROM accounts WHERE operator_id=? ORDER BY player_ref',op);
        table('Wallet virtual pilot','player_ref seed_minor balance_minor',input.player_ref?accounts.filter(a=>a.player_ref===input.player_ref):accounts);
        table('Mutasi wallet','transaction_id original_transaction_id round_id session_id game_id player_ref created_at action status reserve_source movement_source amount_minor balance_minor currency scale ledger_valid',entries);
        const raw=await listProvider(options=>api().transactions(options),op);
        const owners=new Map(ledger.map(row=>[row.transaction_id,row.player_ref]));
        table('Jurnal Core','transaction_id round_id session_id game_id kind amount_minor currency scale',match(raw.map(x=>({...x,transaction_id:x.reference,player_ref:owners.get(x.reference)??null})),input));
      } else {
        const ids=input.round_id?[input.round_id]:[...new Set(ledger.filter(r=>!input.game_id||r.game_id===input.game_id).map(r=>r.round_id))];
        const rows=[];
        for(const id of ids){let r;try{r=await api().round(id);}catch(e){if(e.status!==404) throw e;}
          if(r&&r.operator_id!==op) fault(502,'OPERATOR_MISMATCH');
          const local=ledger.filter(x=>x.round_id===id),head=local[0];
          rows.push({round_id:id,game_id:r?.game_id??head?.game_id,session_id:r?.session_id??head?.session_id,player_ref:head?.player_ref,
            status:r?.status??'unresolved',stake_minor:r?.stake_minor,payout_minor:r?.payout_minor,finished_at:r?.finished_at?iso(r.finished_at):null,
            reserve_reference:local.find(x=>x.action==='debit')?.transaction_id,settlement_reference:local.find(x=>x.action==='credit')?.transaction_id,reversal_reference:local.find(x=>x.action==='reversal')?.transaction_id});}
        table('Inventaris ronde','round_id game_id session_id player_ref status finished_at stake_minor payout_minor reserve_reference settlement_reference reversal_reference',match(rows,input));
      }
      return result;
    }
    if(view==='contracts') {
      table('Kebijakan sandbox','model fee_bps rounding currency payable',[{model:'gross_settled_stake',fee_bps:2000,rounding:'DOWN_PER_GAME',currency:result.currency,payable:false}]);
      table('Catatan kontrak manual','record_key revision at model rate reason document_sha256',recordHistory('contract'));
      return result;
    }
    const run=findRun(input);result.source='Rekonsiliasi independen WeTube × XDPLAY';
    if(view==='billing') table('Dokumen masuk sandbox','record_key revision at run_id currency expected_minor amount_minor variance_minor status document_sha256',recordHistory('invoice'));
    if(view==='billing'||view==='reconciliation') table('Riwayat pemeriksaan','run_id from to as_of',wallet.all('SELECT id AS run_id,start AS "from",end AS "to",created_at FROM wetube_runs WHERE operator=? ORDER BY rowid DESC',op).map(r=>({...r,as_of:iso(r.created_at)})));
    if(!run){result.status='not_synced';return result;}
    const data=JSON.parse(run.payload), r=data.report;
    Object.assign(result,{run_id:run.id,period:r.period,currency:r.currency,scale:r.scale,digest:r.digest,as_of:data.as_of,status:r.status});
    if(view==='reconciliation') {
      table('Pemeriksaan wallet','status ledger_entries transactions accounts',[data.balance]);
      table('Selisih terbuka','round_id reference reason',r.exceptions);
      table('Catatan selisih','object_ref actor at reason',wallet.all('SELECT object_ref,actor,at,reason FROM wetube_comments WHERE operator=? AND run=? ORDER BY at',op,run.id).map(x=>({...x,at:iso(x.at)})));
      table('Reserve terbuka','round_id game_id status stake_minor',data.exposure);
      table('Pembatalan','round_id game_id status',data.voids);
    }
    if(view==='billing'||view==='usage'||view==='reconciliation') {
      const games=input.game_id?r.games.filter(g=>g.game_id===input.game_id):r.games;
      table('Basis draf per game · nonpayable','game_id settled_rounds coin_played_minor payout_minor draft_fee_minor',games);
    }
    if(view==='billing') {
      const receipt=wallet.get('SELECT actor,at,reason FROM wetube_reviews WHERE run=?',run.id);
      table('Telaah draf','status actor at reason',[{status:receipt?'reviewed_nonpayable':'awaiting_review',...receipt,at:receipt?iso(receipt.at):null}]);
    }
    if(r.status!=='review_required'){
      const lines=match(data.rounds,input);
      if(view==='win-loss'||view==='overview'||view==='usage') {
        const m=metrics(lines);table('Hasil periode','settled_rounds stake_minor payout_minor player_net operator_margin wins losses pushes win_rate rtp',[m]);
        if(view==='overview') table('Aktivitas ronde','players sessions settled_rounds pending_rounds open_exceptions',[
          {players:new Set(lines.map(x=>x.player_ref).filter(Boolean)).size,sessions:new Set(lines.map(x=>x.session_id)).size,settled_rounds:lines.length,pending_rounds:data.exposure.length,open_exceptions:r.exceptions.length}]);
      }
      result.tables.push(reportColumns(lines));
    }
    return result;
  }
  return {policy,access,recoverRevocations,requireConnection:actor=>requireRole(actor,views.connection),visible,bindViewer,knownViewer,latestTicket,beginLaunch,track,revokeViewer,change,read,
    async exported(actor,view){requireRole(actor,views[view]);requireRole(actor,rights.export);await wallet.durable(()=>audit(actor,'export',view,'Unduhan laporan'));}};
}
