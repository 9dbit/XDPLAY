// Synthetic, offline UI fixtures. Use a clean Node 24 process.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {GET} from '../src/app/console/[[...path]]/route.ts';

const login="state.csrf=result.csrf;state.identity=result.identity;state.page='staff';";
const status="const state=r.approved?'Approved':r.restartRequired?'A new request is required':r.requested?'Awaiting final approval':'Awaiting request';";
const identity={kind:'staff',mfa_verified:true};

async function mount(t,source,path='/staff.js'){
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(new URL(url).pathname,path);
  assert.equal(init.method,'GET');
  return new Response(source,{headers:{'Content-Type':'application/javascript'}});
 });
 const r=await GET(new Request('https://xd-play.com/console'+path,{headers:{host:'xd-play.com'}}));
 assert.equal(r.status,200);
 assert.match(r.headers.get('cache-control'),/no-store/);
 return r.text();
}
test('only an explicit inbox link on verified individual sign-in opens the assignment',async t=>{
 const code=await mount(t,login);
 const landing=(hash,person=identity,mfa=true,codes=false,screen=true)=>{
  const state={};
  runInNewContext(code,{location:{hash},state,document:{getElementById:id=>mfa&&id==='staff-login-mfa'},
   pages:{inbox:screen?()=>{}:undefined},result:{identity:person,csrf:'fixture',recovery_codes:codes}});
  assert.equal(state.csrf,'fixture');
  assert.equal(state.identity,person);
  return state.page;
 };
 assert.equal(landing('#inbox'),'inbox');
 for(const hash of ['','#release','#staff','#inbox?confirm=yes','#https://example.org','#inbox/../'])assert.equal(landing(hash),'staff');
 assert.equal(landing('#inbox',{kind:'staff',mfa_verified:false}),'staff');
 assert.equal(landing('#inbox',{kind:'shared',mfa_verified:true}),'staff');
 assert.equal(landing('#inbox',identity,false),'staff');
 assert.equal(landing('#inbox',identity,true,true),'staff');
 assert.equal(landing('#inbox',identity,true,false,false),'staff');
});
test('only current staff receipts and a complete set can show confirmation',async t=>{
 const code=await mount(t,status);
 const show=patch=>{
  const r=Object.freeze({current:true,registered:true,action:'approve',pending:[],digest:'test',...patch});
  return runInNewContext(code+';state',{r});
 };
 assert.match(show({pending:['gate']}),/1 check left/);
 assert.match(show({canSign:true,pending:['a','b']}),/2 checks left/);
 assert.match(show({pending:null}),/Waiting for verified/);
 assert.match(show({digest:null,approved:true,requested:true}),/Waiting for verified/);
 assert.match(show({action:'request',canSign:true}),/Your turn to submit/);
 assert.match(show({action:'approve',canSign:true,requested:true}),/Your turn to approve/);
 assert.match(show({action:'request',requested:true}),/Waiting for final approval/);
 assert.match(show({registered:false}),/Register/);
 assert.match(show({requested:true,approved:true}),/2\/2 signed/);
 assert.match(show({current:false,requested:true,approved:true}),/assignment required/);
 assert.match(show({restartRequired:true,requested:true,approved:true}),/renew/);
 assert.doesNotMatch(show({approved:true}),/Approved/);
});
test('new and ambiguous staff views are untouched',async t=>{
 const src=login+login+status+status+'/* future renderer */';
 assert.equal(await mount(t,src),src);
});
test('the signing API response is never patched',async t=>{
 const raw=JSON.stringify({message:status,review:null});
 assert.equal(await mount(t,raw,'/api/provider-signing'),raw);
});
