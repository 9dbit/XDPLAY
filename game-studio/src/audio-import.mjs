import {mediaAsset} from './studio-media-schema.mjs';
import {editorId} from './editor-id.mjs';
export const AUDIO_LIMIT=6*1024*1024;
export function audioMime(bytes){
 const s=String.fromCharCode(...bytes.slice(0,12));
 if(s.startsWith('RIFF')&&s.slice(8)==='WAVE')return 'audio/wav';
 if(s.startsWith('OggS'))return 'audio/ogg';
 if(s.startsWith('\x1aE\xdf\xa3'))return 'audio/webm';
 if(s.startsWith('ID3')||(bytes[0]===255&&(bytes[1]&224)===224))return 'audio/mpeg';
 throw Error('Unsupported or damaged audio. Choose MP3, WAV, OGG or WebM.');
}
export function checkAudioBudget(tracks){
 if(tracks.length>32)throw Error('Maximum 32 tracks.');
 if(JSON.stringify(tracks).length>11*1024*1024)throw Error('Audio bundle exceeds 11 MB.');
 return tracks;
}
export async function decodeAudio(bytes){
 const Context=globalThis.AudioContext||globalThis.webkitAudioContext;
 if(!Context)throw Error('Audio decoding is unavailable in this browser.');
 const context=new Context();let timer;
 try{
  const buffer=await Promise.race([context.decodeAudioData(bytes.slice(0)),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Audio decoding timed out. Try a shorter file.')),15000);})]);
  if(!Number.isFinite(buffer.duration)||buffer.duration<=0||buffer.length*buffer.numberOfChannels*4>80*1024*1024)throw Error('Audio is empty or too large when decoded.');
  return buffer.duration;
 }catch(e){throw Error(e.message?.includes('Audio')?e.message:'This browser cannot decode this audio file.');}
 finally{clearTimeout(timer);await context.close().catch(()=>{});}
}
export async function importAudio(file,{decode=decodeAudio}={}){
 if(!file||!file.size||file.size>AUDIO_LIMIT)throw Error('Choose audio up to 6 MB per file.');
 const bytes=await file.arrayBuffer(),mime=audioMime(new Uint8Array(bytes));
 // Check actual bytes, not the OS-supplied MIME label. Never accept a renamed image or HTML file.
 await decode(bytes);
 const src=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('Could not read audio file.'));r.readAsDataURL(new Blob([bytes],{type:mime}));});
 mediaAsset(src,'audio');
 return {id:editorId(),name:(file.name||'Imported audio').slice(0,100),src,volume:75,muted:false,solo:false,loop:false,rate:1,start:0,end:0};
}
export async function importAudioBatch(files,existing=[]){
 if(existing.length+files.length>32)throw Error('Maximum 32 tracks.');
 const next=[...existing];
 for(const file of files)next.push(await importAudio(file));
 return checkAudioBudget(next); // Commit atomically, only after every file is valid.
}
export const SOUND_EFFECTS=[
 {id:'studio_ui_click',name:'UI Button Click',file:'ui-button-click-147358.mp3',author:'Universfield',source:'https://pixabay.com/id/sound-effects/film-efek-khusus-ui-button-click-147358/',slot:'ui_click'},
 {id:'studio_spin_whoosh',name:'Spin transition · Whoosh',file:'whoosh-379079.mp3',author:'Virtual_Vibes',source:'https://pixabay.com/sound-effects/film-special-effects-whoosh-short-realistic-379079/',slot:'spin_start'},
 {id:'studio_coin_feedback',name:'Coin feedback · Coin Drop',file:'coin-drop-39914.mp3',author:'Rickmk2 / Freesound',source:'https://pixabay.com/sound-effects/film-special-effects-coin-drop-39914/',slot:'symbol_win'}
];
export async function importLibraryEffect(effect){
 if(!SOUND_EFFECTS.includes(effect))throw Error('Unknown sound effect.');
 const response=await fetch('/audio-library/'+effect.file,{signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('Sound effect could not be loaded.');
 const imported=await importAudio(new File([await response.blob()],effect.file));
 return {...imported,id:effect.id,name:effect.name,volume:effect.slot==='ui_click'?45:65};
}
