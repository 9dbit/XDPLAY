// Run locally on the reviewer's device. The public request has no signing authority.
import {createHash, generateKeyPairSync} from 'node:crypto';
import {mkdirSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join, resolve} from 'node:path';

try {
 const [reviewer, directory, ...extra] = process.argv.slice(2);
 if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{1,63}$/.test(reviewer || '') || extra.length) {
  throw Error('Usage: node qualification/create-reviewer-key.mjs USERNAME [NEW_DIRECTORY]');
 }
 if (process.platform === 'win32') throw Error('Run inside WSL using its Linux home directory for private-key permissions.');
 const output = directory ? resolve(directory) : join(homedir(), 'xdplay-reviewer-' + reviewer);
 // Requiring a new directory prevents replacement of an existing signing identity.
 mkdirSync(output,{mode:0o700});
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const request={
  reviewer, algorithm:'Ed25519', public_key_pem:publicKey.export({format:'pem',type:'spki'}),
  fingerprint_sha256:createHash('sha256').update(publicKey.export({format:'der',type:'spki'})).digest('hex')
 };
 writeFileSync(join(output,'reviewer-private.pem'),privateKey.export({format:'pem',type:'pkcs8'}),{flag:'wx',mode:0o600});
 const requestPath=join(output,'public-enrollment.json');
 writeFileSync(requestPath,JSON.stringify(request,null,2)+'\n',{flag:'wx',mode:0o600});
 console.log('Public file to share with the XDPLAY Owner: '+requestPath);
 console.log('SHA-256 (SPKI DER): '+request.fingerprint_sha256);
} catch(error) {
 console.error(error.code === 'EEXIST' ? 'Directory exists. Use the existing public-enrollment.json or select a new directory for an intentional rotation.' : error.message);
 process.exitCode=1;
}
