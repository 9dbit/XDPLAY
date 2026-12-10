import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import {callbackHandler} from '../gateway.mjs';
import {walletHeaders} from '../../reference-wallet/wallet.mjs';
test('public listener forwards only signed synthetic callbacks without administrative credentials',async()=>{
 const operator='op_qualification_fixture',audience='fixture-audience',secret='fixture-secret-'.repeat(4),calls=[];
 const server=http.createServer(callbackHandler({operator,audience,secret,forward:async(url,options)=>{calls.push({url,options});return Response.json({received:true});}}));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
 try{
  const path='/wallet/balance',body=JSON.stringify({operator_id:operator});
  const headers=walletHeaders({secret,operatorId:operator,environment:'preproduction',audience,pathname:path,body});
  for(const denied of ['/admin/operators','/health','/wallet/balance?admin=1'])assert.equal((await fetch(base+denied,{method:'POST',headers,body})).status,404);
  assert.equal((await fetch(base+path,{method:'POST',body})).status,401);
  assert.equal((await fetch(base+path,{method:'POST',headers,body:'{}'})).status,401);
  assert.equal(calls.length,0);
  assert.equal((await fetch(base+path,{method:'POST',headers:{...headers,authorization:'fixture'},body})).status,200);
  assert.equal(calls.length,1);assert.equal(calls[0].options.headers.authorization,undefined);assert.equal(new URL(calls[0].url).pathname,path);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
