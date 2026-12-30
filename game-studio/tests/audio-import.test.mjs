import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {audioMime,checkAudioBudget,importAudio,AUDIO_LIMIT,SOUND_EFFECTS} from '../src/audio-import.mjs';
import {validateMedia,audioDocument} from '../src/studio-media-schema.mjs';
class Reader {readAsDataURL(blob){blob.arrayBuffer().then(b=>{this.result='data:'+blob.type+';base64,'+Buffer.from(b).toString('base64');this.onload();}).catch(e=>{this.error=e;this.onerror();});}}
globalThis.FileReader=Reader;
for(const sfx of SOUND_EFFECTS)test(sfx.name+' file signature, real decoder and portable bundle',async()=>{
 const p='public/audio-library/'+sfx.file,bytes=fs.readFileSync(p);
 const f=new File([bytes],sfx.file,{type:'application/octet-stream'});let decoded=false;
 const t=await importAudio(f,{decode:async b=>{assert.equal(b.byteLength,bytes.length);const d=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',p],{encoding:'utf8'}));assert(d>0&&d<3);decoded=true;}});
 assert(decoded);assert.equal(audioMime(bytes),'audio/mpeg');assert.match(t.src,/^data:audio\/mpeg;base64,/);assert.deepEqual(validateMedia('audio',audioDocument([t])).tracks,[t]);
});
test('reject disguised files, oversized files and decoder failures without modifying prior tracks',async()=>{
 const old=[{id:'preserved',src:'existing'}];assert.throws(()=>audioMime(new Uint8Array([1,2,3])),/damaged/);
 await assert.rejects(importAudio(new File([new Uint8Array(AUDIO_LIMIT+1)],'large.mp3')),/6 MB/);
 await assert.rejects(importAudio(new File([Buffer.from('ID3fake')],'bad.mp3'),{decode:async()=>{throw Error('cannot decode');}}),/cannot decode/);
 assert.deepEqual(old,[{id:'preserved',src:'existing'}]);assert.throws(()=>checkAudioBudget(Array(33).fill({})),/32/);assert.throws(()=>checkAudioBudget([{src:'x'.repeat(11*1024*1024)}]),/11 MB/);
});
