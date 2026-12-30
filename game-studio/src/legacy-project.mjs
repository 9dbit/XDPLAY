import {validateDesign} from './visual-schema.mjs';
import registry from './visual-registry.json' with {type:'json'};
export const LEGACY_FORMAT='xdplay.studio.existing.v1';
export const editorId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
const copy=v=>JSON.parse(JSON.stringify(v));
export const mapping={spinbutton:'id-spin',autobtn:'id-auto',turbobtn:'id-turbo',buybtn:'id-buyFeature',antebtn:'id-anteFeature',winamount:'id-win',reels:'id-reels',winbanner:'class-win-banner',minus:'id-minus',plus:'id-plus',menubtn:'id-menu',soundbtn:'id-sound',infobtn:'id-help'};
export function validateExisting(p){
 if(!p||p.gameId!=='empire-of-atlantis'||!Array.isArray(p.layers)||p.layers.length>300||!p.canvas||!Array.isArray(p.audio)||p.audio.length>32||!p.brand||!p.economy)throw Error('Choose an existing Atlantis Studio project.');
 if(JSON.stringify(p).length>11*1024*1024)throw Error('Project exceeds 11 MB.');
 if(new Set(p.layers.map(l=>l.id)).size!==p.layers.length)throw Error('Duplicate layer ID.');
 for(const l of p.layers){if(!l.id||!l.name||!['image','text','button','background','reels'].includes(l.type))throw Error('Invalid layer.');for(const r of [l,l.mobile].filter(Boolean))for(const k of ['x','y','width','height'])if(!Number.isFinite(r[k])||Math.abs(r[k])>10000)throw Error('Invalid geometry.');if(l.src&&!/^(?:data:image\/(?:png|jpeg|webp);base64,|\/?presets\/|\/?atlantis-animation\/)/.test(l.src))throw Error('Unknown image source.');}
 return copy(p);
}
// Private editor state is deliberately separate from the compiled runtime document.
export function existingWorkspace(p,baseDocument){p=validateExisting(p);return{canvas:{...p.canvas,editor_format:LEGACY_FORMAT,editor_project:p,...(baseDocument?{editor_base_document:copy(baseDocument)}:{})},audio:p.audio,economy:p.economy,brand:p.brand};}
export function restoreExisting(w){if(w?.canvas?.editor_format!==LEGACY_FORMAT)throw Error('This checkpoint belongs to the native adapter. Open it in Native Layout.');return validateExisting(w.canvas.editor_project);}
export function compileExisting(p,baseline,baseDocument){
 validateExisting(p);
 const document=copy(baseDocument||{elements:{},nodes:[],animations:[]});
 Object.assign(document,{schema_version:3,game:p.gameId,adapter:'visual-v3'});
 document.nodes??=[];document.animations??=[];document.elements??={};
 const issues=[],layers={},native=registry[p.gameId].legacy_layers,own=[];
 const imageKey=src=>src?.startsWith('data:')?src:Object.keys(registry[p.gameId].assets).find(k=>{
  const url=registry[p.gameId].assets[k].url.split('?')[0];
  return url.endsWith('/'+src?.split('/').at(-1))||url.endsWith('/atlantis-'+src?.split('/').at(-1));
 });
 for(const b of baseline.layers){
  const l=p.layers.find(x=>x.id===b.id);if(!l){layers[b.id]={visible:false};continue;}
  const r=l.mobile||l,br=b.mobile||b,delta={};
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const circle=!!l.engineCircle,scaleX=1080/393,scaleY=1920/852;
  if(r.x!==br.x)delta.x=r.x*scaleX;
  if(r.y!==br.y||circle&&r.width!==br.width){delta.y=circle?(r.y+r.height/2)*scaleY-(l.engineH||b.engineH||r.height*scaleY)*(r.width*scaleX)/(l.engineW||b.engineW||r.width*scaleX)/2:r.y*scaleY;}
  if(r.width!==br.width)delta.w=r.width*scaleX;
  if(r.height!==br.height)delta.h=circle?(l.engineH||b.engineH||r.height*scaleY)*(r.width*scaleX)/(l.engineW||b.engineW||r.width*scaleX):r.height*scaleY;
  for(const k of ['opacity','rotate','visible','z'])if(!same(l[k],b[k])&&l[k]!==undefined)delta[k]=l[k];
  if(l.fontSize!==b.fontSize)delta.font=l.fontSize*scaleX;
  if(l.fontFamily!==b.fontFamily)delta.fontFamily=l.fontFamily;
  if(l.fill!==b.fill)delta.color=l.fill;
  if(l.text!==b.text){if(native[l.id]?.text)delta.text=l.text;else issues.push(l.name+': live value text is supplied by the game; edit typography instead.');}
  if(l.src!==b.src){const image=imageKey(l.src);if(image)delta.image=image;else issues.push(l.name+': choose a registered image or upload PNG, JPEG or WebP.');}
  if(Object.keys(delta).length)layers[l.id]=delta;
 }
 for(const l of p.layers.filter(l=>!baseline.layers.some(b=>b.id===l.id))){
  const r=l.mobile||l,id=l.id.startsWith('n_')?l.id:'n_'+l.id.replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,60).padEnd(6,'_');own.push(id);
  const image=l.type==='image'?imageKey(l.src):null;if(l.type==='image'&&!image){issues.push(l.name+': choose a registered image or upload a raster image.');continue;}
  const type=l.type==='image'?'image':l.type==='text'||l.type==='button'?'text':'shape';
  const n={id,name:l.name,type,parent:'root',layouts:{all:{x:r.x,y:r.y,width:r.width,height:r.height,opacity:l.opacity/100,visibility:l.visible?'visible':'hidden',rotate:l.rotate||0,...(type==='text'?{fontSize:Math.max(8,l.fontSize||24),fontFamily:l.fontFamily||'system-ui',color:l.fill||'#ffffff'}:{})}},...(type==='image'?{image}:type==='text'?{text:l.text||l.caption||''}:{})};
  document.nodes=document.nodes.filter(x=>x.id!==id).concat(n);
 }
 const presentation={...(document.presentation||{})};
 if(Object.keys(layers).length)presentation.layers={...presentation.layers,...layers};
 if(JSON.stringify(p.animation)!==JSON.stringify(baseline.animation))presentation.cinematic=copy(p.animation);
 if(JSON.stringify(p.spinMotion)!==JSON.stringify(baseline.spinMotion))presentation.spinMotion=copy(p.spinMotion);
 if(Object.keys(presentation).length)document.presentation=presentation;
 validateDesign(registry,p.gameId,document);return{document,issues};
}
export async function localExistingCheckpoint(project){const p=validateExisting(project),db=await existingDB();return new Promise((resolve,reject)=>{const tx=db.transaction('checkpoints','readwrite'),row={id:'local_'+editorId(),created_at:Date.now(),project:p};tx.objectStore('checkpoints').put(row);tx.oncomplete=()=>{db.close();resolve(row);};tx.onerror=()=>{db.close();reject(tx.error);};});}
export async function localExistingHistory(){const db=await existingDB();return new Promise((resolve,reject)=>{const tx=db.transaction('checkpoints','readonly'),r=tx.objectStore('checkpoints').getAll();r.onsuccess=()=>resolve(r.result.sort((a,b)=>b.created_at-a.created_at));tx.oncomplete=()=>db.close();tx.onerror=()=>reject(tx.error);});}
function existingDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open('xdplay-existing-studio-checkpoints',1);r.onupgradeneeded=()=>r.result.createObjectStore('checkpoints',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
