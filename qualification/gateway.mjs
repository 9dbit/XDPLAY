// The public listener accepts five signed actions for one synthetic operator.
// Each private TLS port forwards to a fixed service inside this QA environment.
import http from 'node:http';
import net from 'node:net';
import tls from 'node:tls';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {canonical} from '../reference-wallet/wallet.mjs';

const callbackPaths=new Set(['balance','debit','credit','reversal','status'].map(action=>'/wallet/'+action));
const signatureHeaders=['x-softtech-key','x-softtech-nonce','x-softtech-timestamp','x-softtech-signature','x-wallet-version','x-wallet-environment','x-wallet-audience'];
const walletOrigin='http://xdqa11-wallet.railway.internal:8080';
export function callbackHandler({operator,audience,secret,forward=fetch}){
 if(!/^op_qualification_[-\w]{4,60}$/.test(operator)||!audience||!secret||secret.length<40)throw Error('Incomplete QA identity');
 return async(req,res)=>{
  function reply(status){res.writeHead(status,{'cache-control':'no-store'});res.end();}
  if(req.method!=='POST'||!callbackPaths.has(req.url))return reply(404);
  const h=req.headers,ts=h['x-softtech-timestamp'],nonce=h['x-softtech-nonce'],sig=h['x-softtech-signature'];
  if(h['x-wallet-version']!=='2'||h['x-wallet-environment']!=='preproduction'||h['x-wallet-audience']!==audience||
     h['x-softtech-key']!=='wallet-'+operator||!/^\d{10,11}$/.test(ts||'')||Math.abs(Date.now()/1000-Number(ts))>300||
     !/^[-\w]{16,80}$/.test(nonce||'')||!/^[0-9a-f]{64}$/.test(sig||''))return reply(401);
  try{
   const chunks=[];let size=0;
   for await(const chunk of req){size+=chunk.length;if(size>65536)return reply(413);chunks.push(chunk);}
   const body=Buffer.concat(chunks),expected=createHmac('sha256',secret).update(canonical(2,'preproduction',audience,'POST',req.url,ts,nonce,body)).digest();
   if(!timingSafeEqual(Buffer.from(sig,'hex'),expected))return reply(401);
   const headers=Object.fromEntries(signatureHeaders.map(k=>[k,h[k]]));headers['content-type']='application/json';
   const response=await forward(walletOrigin+req.url,{method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(10000)});
   const data=await response.arrayBuffer();res.writeHead(response.status,{'content-type':'application/json','cache-control':'no-store'});res.end(Buffer.from(data));
  }catch{if(!res.headersSent)reply(502);else res.destroy();}
 };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const env=process.env;
 if(env.RAILWAY_ENVIRONMENT_ID!==env.QA_ENVIRONMENT_ID||!env.QA_ENVIRONMENT_ID||env.RAILWAY_ENVIRONMENT_NAME!=='qualification-043e1f5')throw Error('Expected isolated qualification environment');
 const options={cert:Buffer.from(env.QA_TLS_CERT,'base64'),key:Buffer.from(env.QA_TLS_KEY,'base64'),minVersion:'TLSv1.2'};
 const publicServer=http.createServer({requestTimeout:15000,headersTimeout:10000},callbackHandler({operator:env.QA_OPERATOR_ID,audience:env.QA_AUDIENCE,secret:env.QA_CALLBACK_SECRET}));
 publicServer.listen(8080,'::');
 for(const [index,service] of ['core','wallet','uno','mahjong','skygate'].entries()){
  tls.createServer(options,client=>{
   const upstream=net.connect({host:'xdqa11-'+service+'.railway.internal',port:8080});
   client.on('error',()=>upstream.destroy());upstream.on('error',()=>client.destroy());
   client.on('close',()=>upstream.destroy());upstream.on('close',()=>client.destroy());
   client.pipe(upstream).pipe(client);
  }).listen(8441+index,'::');
 }
}
