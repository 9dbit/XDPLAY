import {generateAuthenticationOptions,generateRegistrationOptions,verifyAuthenticationResponse,verifyRegistrationResponse} from '@simplewebauthn/server';
import {fail} from './security.mjs';
const origin='https://xd-play.com', rpID='xd-play.com';

export async function staffPasskeyOptions(s,key,action){
 return action==='register'?await generateRegistrationOptions({rpName:'XDPLAY',rpID,
  userID:new TextEncoder().encode(s.staff_id),userName:s.username,attestationType:'none',
  authenticatorSelection:{residentKey:'preferred',userVerification:'required'}}):
  await generateAuthenticationOptions({rpID,userVerification:'required',allowCredentials:[{id:key.id}]});
}

export async function verifyStaffPasskey(key,action,response,challenge){
 const args={response,expectedChallenge:challenge,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true};
 let verification;
 try{
  if(action==='register')verification=await verifyRegistrationResponse(args);
  else {
   if(response?.id!==key.id)throw Error('credential');
   verification=await verifyAuthenticationResponse({...args,credential:{id:key.id,publicKey:new Uint8Array(Buffer.from(key.public_key,'base64url')),counter:key.counter}});
  }
 }catch{fail(403,'PASSKEY_VERIFICATION_FAILED');}
 if(!verification.verified)fail(403,'PASSKEY_VERIFICATION_FAILED');
 return verification;
}
