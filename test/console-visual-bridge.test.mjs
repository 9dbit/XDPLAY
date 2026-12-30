import {test} from 'node:test';import assert from 'node:assert/strict';import {GET,POST} from '../src/app/console/[[...path]]/route.ts';
test('bridge assets use only the existing console mount',async t=>{
 for(const path of ['/visual-bridge.html','/visual-bridge.js']){
  const content=path.endsWith('.html')?'<script src="./visual-bridge.js"></script>':"const api=new URL('./api/',location.href)";
  const stub=t.mock.method(globalThis,'fetch',async(url,init)=>{assert.equal(new URL(url).pathname,path);assert.equal(init.method,'GET');assert.equal(init.headers.get('Cookie'),null);return new Response(content);});
  const r=await GET(new Request('https://xd-play.com/console'+path,{headers:{host:'xd-play.com'}}));assert.equal(r.status,200);assert.equal(await r.text(),content);stub.mock.restore();
 }
});
test('unknown assets and cross-origin writes remain refused',async()=>{
 for(const path of ['/not-allowed.js','/../visual-bridge.html'])assert.equal((await GET(new Request('https://xd-play.com/console'+path,{headers:{host:'xd-play.com'}}))).status,404);
 const r=await POST(new Request('https://xd-play.com/console/api/visual/uno-luck/publish',{method:'POST',headers:{host:'xd-play.com',origin:'https://studio.xd-play.com','Content-Type':'application/json'},body:'{}'}));assert.equal(r.status,403);
});
test('visual API preserves staff cookie, CSRF and request body',async t=>{
 const data=JSON.stringify({revision:'baseline',expected_revision:'baseline'});
 t.mock.method(globalThis,'fetch',async(url,init)=>{assert.equal(new URL(url).pathname,'/api/visual/uno-luck/publish');assert.equal(init.headers.get('Cookie'),'stp_session=fixture-token');assert.equal(init.headers.get('X-CSRF-Token'),'fixture-csrf');assert.equal(await new Response(init.body).text(),data);return new Response('{"id":"baseline"}',{headers:{'Content-Type':'application/json'}})});
 const r=await POST(new Request('https://xd-play.com/console/api/visual/uno-luck/publish',{method:'POST',headers:{host:'xd-play.com',origin:'https://xd-play.com','sec-fetch-site':'same-origin','Content-Type':'application/json',cookie:'__Secure-xdplay_console=fixture-token','X-CSRF-Token':'fixture-csrf'},body:data}));assert.equal(r.status,200);assert.deepEqual(await r.json(),{id:'baseline'});
});