// Node 24. Synthetic staff records only. No external network or persistent data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {setImmediate as turn} from 'node:timers/promises';
import {GET} from '../src/app/console/[[...path]]/route.ts';

const slot = "c.innerHTML=Object.entries(d.provider_checks).map(([k,v])=>'<p>'+tag(v?'passed':'pending')+' '+esc(k.replaceAll('_',' '))+'</p>').join('');";
const engine = 'engine_volume_recovery';
const wallet = 'wallet_reference_verified';
const before = Date.now() - 24 * 3600000;

async function asset(t, source, path = '/app.js') {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(new URL(url).pathname, path);
    assert.equal(options.method, 'GET');
    return new Response(source, {headers:{'Content-Type':'application/javascript'}});
  });
  const response = await GET(new Request('https://xd-play.com/console'+path, {headers:{host:'xd-play.com'}}));
  assert.equal(response.status,200);
  assert.match(response.headers.get('cache-control'),/no-store/);
  return response.text();
}

function harness(script, lookup) {
  const create = () => ({children:[],isConnected:true,append(...nodes){this.children.push(...nodes)},setAttribute(){}});
  const document = {createElement:create,createDocumentFragment:create};
  const c = {contains(row){return this.rows.includes(row)},replaceChildren(fragment){this.rows=fragment.children}};
  const state = {identity:{kind:'staff',mfa_verified:true}};
  const request = async (path,options) => {
    assert.equal(options.method,undefined);
    assert.ok(['/console/api/recovery-review','/console/api/wallet-reference-review'].includes(path));
    return lookup(path);
  };
  const context = {document,c,state,request,AbortSignal,time:n=>new Date(n).toISOString()};
  return {state,render:async checks=>{
    const d=Object.freeze({provider_checks:Object.freeze(checks)});
    runInNewContext(script,{...context,d},{timeout:1000});
    await turn();
    return c.rows.map(row=>({badge:row.children[0].textContent,detail:row.children[2].textContent}));
  }};
}

test('passing checks keep their original result without history requests', async t=>{
  let calls=0;
  const view=harness(await asset(t,slot),()=>{calls++});
  const rows=await view.render({[engine]:true,[wallet]:true,backup_verified:true});
  assert.deepEqual(rows.map(x=>x.badge),['passed','passed','passed']);
  assert.equal(calls,0);
});

test('approval persists visibly after expiry, without counting as a current pass', async t=>{
  const view=harness(await asset(t,slot),path=>path.endsWith('recovery-review')
    ? {review:{status:'approved',current:true,expires:before}}
    : {available:true,review:{status:'approve',current:false,report:{finished_at:new Date(before-7*86400000).toISOString()}}});
  const rows=await view.render({[engine]:false,[wallet]:false,legal_approval:false});
  for(const row of rows.slice(0,2)){
    assert.equal(row.badge,'passed previously');
    assert.match(row.detail,/Evidence expired .*Release blocked/);
  }
  assert.equal(rows[2].badge,'pending');
});

test('no review and a request for retest are distinct',async t=>{
  const view=harness(await asset(t,slot),path=>({review:path.endsWith('recovery-review')?null:{status:'retest'}}));
  assert.deepEqual((await view.render({[engine]:false,[wallet]:false})).map(x=>x.badge),['pending','retest']);
});

test('missing targets and history lookup failures cannot create a pass',async t=>{
  const view=harness(await asset(t,slot),path=>{
    if(path.endsWith('recovery-review')) throw Error('offline');
    return {available:false,review:{status:'approve',current:false}};
  });
  const rows=await view.render({[engine]:false,[wallet]:false});
  assert.equal(rows[0].badge,'not verified');
  assert.match(rows[1].detail,/target unavailable/);
});

test('a session without verified staff identity never reads review data', async t=>{
  let calls=0;
  const view=harness(await asset(t,slot),()=>{calls++});
  view.state.identity=null;
  assert.equal((await view.render({[wallet]:false}))[0].badge,'pending');
  assert.equal(calls,0);
});

test('unrecognized and duplicate renderers pass through unchanged',async t=>{
  const source='/* updated renderer */'+slot+slot;
  assert.equal(await asset(t,source),source);
});

test('API responses are never rewritten',async t=>{
  const source=JSON.stringify({provider_checks:{[wallet]:false},message:slot});
  assert.equal(await asset(t,source,'/api/release-control'),source);
});
