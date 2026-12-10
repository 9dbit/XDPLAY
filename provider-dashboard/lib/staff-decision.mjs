import {requireStaff} from './staff-policy.mjs';
import {createHash} from 'node:crypto';
import {fail} from './security.mjs';
import {staffPasskeyOptions,verifyStaffPasskey} from './staff-passkey.mjs';

export const keyFor = (core,s) => core.get('SELECT * FROM review_passkeys WHERE staff=? AND auth_version=?',s.staff_id,s.auth_version);
export async function reviewPasskeyOptions(core,session,data,flow){
 requireStaff(core,session,'self:manage');
 const evidence=data.action==='register'?null:await flow.evidence();
 const {s,key,digest}=flow.context(core,session,data,evidence);
 const options=await staffPasskeyOptions(s,key,data.action);
 if(flow.bindChallenge && data.action!=='register'){
  const binding=createHash('sha256').update(JSON.stringify([flow.scope,data.action,data.id,digest])).digest();
  options.challenge=Buffer.concat([Buffer.from(options.challenge,'base64url'),binding]).toString('base64url');
 }
 flow.context(core,session,data,evidence);
 core.run('DELETE FROM staff_decision_challenges WHERE expires<=?',core.clock());
 core.run('INSERT OR REPLACE INTO staff_decision_challenges VALUES(?,?,?,?,?,?,?)',s.id_hash,options.challenge,flow.scope,data.id,data.action,digest,core.clock()+300000);
 return options;
}
export async function confirmPasskeyDecision(core,session,data,flow){
 const s=requireStaff(core,session,'self:manage');
 const ch=core.get('DELETE FROM staff_decision_challenges WHERE session=? RETURNING *',s.id_hash);
 if(!ch||ch.expires<=core.clock()||ch.scope!==flow.scope||ch.request_id!==data.id||ch.action!==data.action)fail(409,'REVIEW_CHALLENGE_CHANGED');
 const key=keyFor(core,s);
 if((data.action==='register')===!!key)fail(409,'REVIEW_CHANGED');
 const proof=await verifyStaffPasskey(key,data.action,data.response,ch.challenge);
 const evidence=data.action==='register'?null:await flow.evidence();
 return core.transaction(()=>{
  const now=flow.context(core,session,data,evidence);
  if(core.clock()>=ch.expires||ch.digest!==now.digest||key?.id!==now.key?.id||key?.counter!==now.key?.counter)fail(409,'REVIEW_CHALLENGE_CHANGED');
  if(data.action==='register'){
   const c=proof.registrationInfo.credential;
   core.run('INSERT INTO review_passkeys VALUES(?,?,?,?,?)',c.id,s.staff_id,s.auth_version,Buffer.from(c.publicKey).toString('base64url'),c.counter);
  }else{
   core.run('UPDATE review_passkeys SET counter=? WHERE id=?',proof.authenticationInfo.newCounter,key.id);
   flow.record(core,now,data,ch);
  }
  core.audit('staff:'+s.staff_id,flow.scope+'.passkey_'+data.action,data.id,{digest:now.digest,credential_id:data.response.id});
  return {verified:true};
 });
}
