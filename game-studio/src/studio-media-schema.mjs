// Shared declarative media schema. No scripts, economy fields, remote audio or arbitrary markup.
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
const bad=message=>{throw Error(message);};
const keys=(o,allowed)=>{if(!plain(o)||Object.keys(o).some(k=>!allowed.includes(k)))bad('Unknown media property');};
const number=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
export function mediaAsset(src,kind){
 const types=kind==='audio'?'audio/(?:mpeg|mp3|wav|x-wav|ogg|webm)':'image/(?:png|jpeg|webp)';
 if(typeof src!=='string'||src.length>(kind==='audio'?8.4e6:1.4e6))bad('Media file exceeds size limit');
 const m=src.match(new RegExp('^data:('+types+');base64,([A-Za-z0-9+/]+={0,2})$'));
 if(!m||m[2].length%4)bad('Use an uploaded media file');
 let head;try{head=atob(m[2].slice(0,64));}catch{bad('Invalid media encoding');}
 const mime=m[1],valid=mime.endsWith('png')?head.startsWith('\x89PNG\r\n\x1a\n'):mime.endsWith('jpeg')?head.startsWith('\xff\xd8\xff'):mime.endsWith('webp')?head.startsWith('RIFF')&&head.slice(8,12)==='WEBP':/wav$/.test(mime)?head.startsWith('RIFF')&&head.slice(8,12)==='WAVE':mime.endsWith('ogg')?head.startsWith('OggS'):mime.endsWith('webm')?head.startsWith('\x1aE\xdf\xa3'):head.startsWith('ID3')||(head.charCodeAt(0)===255&&(head.charCodeAt(1)&224)===224);
 if(!valid)bad('File signature does not match its media type');
 return {mime,base64:m[2]};
}
export function validateMedia(channel,d){
 if(JSON.stringify(d||null).length>12*1024*1024)bad('Media bundle exceeds 12 MB');
 if(channel==='audio'){
  keys(d,['schema_version','channel','tracks']);
  if(d.schema_version!==1||d.channel!=='audio'||!Array.isArray(d.tracks)||d.tracks.length>32)bad('Invalid audio bundle');
  const ids=new Set();
  for(const t of d.tracks){
   keys(t,['id','name','src','volume','muted','solo','loop','rate','start','end']);
   if(typeof t.id!=='string'||!/^[a-zA-Z0-9_-]{6,100}$/.test(t.id)||ids.has(t.id)||typeof t.name!=='string'||!t.name.trim()||t.name.length>100)bad('Invalid or repeated track');ids.add(t.id);
   if(!number(t.volume,0,100)||!number(t.rate,.5,2)||!number(t.start,0,86400)||!number(t.end,0,86400)||(t.end!==0&&t.end<=t.start)||['muted','solo','loop'].some(k=>typeof t[k]!=='boolean'))bad('Invalid track controls');
   mediaAsset(t.src,'audio');
  }
 }else if(channel==='brand'){
  keys(d,['schema_version','channel','name','description','url','accent','image']);
  if(d.schema_version!==1||d.channel!=='brand'||typeof d.name!=='string'||d.name.length>100||typeof d.description!=='string'||d.description.length>300||typeof d.url!=='string'||d.url.length>1000||!/^#[a-fA-F0-9]{6}$/.test(d.accent))bad('Invalid brand settings');
  if(d.url){let u;try{u=new URL(d.url);}catch{bad('Use a valid HTTPS destination');}if(u.protocol!=='https:'||u.username||u.password)bad('Use an HTTPS URL without credentials');}
  if(d.image)mediaAsset(d.image,'image');else if(d.image!==undefined&&d.image!=='')bad('Invalid share image');
 }else bad('Unknown media channel');
 return structuredClone(d);
}
export const audioDocument=tracks=>({schema_version:1,channel:'audio',tracks});
export const brandDocument=brand=>({schema_version:1,channel:'brand',...brand});
