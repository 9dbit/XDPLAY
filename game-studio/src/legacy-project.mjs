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
export function existingWorkspace(p){p=validateExisting(p);return{canvas:{...p.canvas,editor_format:LEGACY_FORMAT,editor_project:p},audio:p.audio,economy:p.economy,brand:p.brand};}
export function restoreExisting(w){if(w?.canvas?.editor_format!==LEGACY_FORMAT)throw Error('This checkpoint belongs to the native adapter. Open it in Native Layout.');return validateExisting(w.canvas.editor_project);}
export function compileExisting(p,baseline,baseDocument){
 validateExisting(p);const document=copy(baseDocument||{schema_version:2,game:p.gameId,adapter:'visual-v2',elements:{},nodes:[],animations:[]});document.schema_version=2;document.adapter='visual-v2';document.nodes??=[];document.animations??=[];const issues=[];
 for(const b of baseline.layers){const l=p.layers.find(x=>x.id===b.id);if(!l){issues.push(b.name+': missing native binding');continue;}const r=l.mobile||l,br=b.mobile||b;const changed=['x','y','width','height'].some(k=>r[k]!==br[k])||['opacity','rotate','visible','fill','fontSize','fontFamily','text','src'].some(k=>l[k]!==b[k]);if(!changed)continue;
 const target=mapping[l.id];if(!target||!registry[p.gameId].elements[target]){issues.push(l.name+': runtime adapter mapping required');continue;}
 if(l.src!==b.src||l.text!==b.text){issues.push(l.name+': native content replacement requires adapter mapping');continue;}
 const props={...(document.elements[target]?.mobile||{})};for(const [k,v] of Object.entries({translateX:r.x-br.x,translateY:r.y-br.y,width:r.width,height:r.height,opacity:l.opacity/100,rotate:l.rotate||0,visibility:l.visible?'visible':'hidden'})){const same=k==='width'?r.width===br.width:k==='height'?r.height===br.height:k==='opacity'?l.opacity===b.opacity:k==='rotate'?(l.rotate||0)===(b.rotate||0):k==='visibility'?l.visible===b.visible:v===0;if(!same)props[k]=v;}
 if(l.fontSize!==b.fontSize)props.fontSize=l.fontSize;if(l.fontFamily!==b.fontFamily)props.fontFamily=l.fontFamily;if(l.fill!==b.fill)props.color=l.fill;
 document.elements[target]={...document.elements[target],mobile:props};
 }
 for(const l of p.layers.filter(l=>!baseline.layers.some(b=>b.id===l.id))){const r=l.mobile||l;let image=l.src;if(l.type==='image'&&!image?.startsWith('data:'))image=Object.keys(registry[p.gameId].assets).find(k=>registry[p.gameId].assets[k].url.split('?')[0].split('/').at(-1)===l.src?.split('/').at(-1));if(l.type==='image'&&!image){issues.push(l.name+': image not registered for publication');continue;}const n={id:l.id,name:l.name,type:l.type==='image'?'image':l.type==='text'?'text':'shape',parent:'root',layouts:{all:{x:r.x,y:r.y,width:r.width,height:r.height,opacity:l.opacity/100,visibility:l.visible?'visible':'hidden',...(l.type==='text'?{fontSize:l.fontSize||24,fontFamily:l.fontFamily||'system-ui',color:l.fill||'#ffffff'}:{})}},...(l.type==='image'?{image}:l.type==='text'?{text:l.text||''}:{})};document.nodes=document.nodes.filter(x=>x.id!==n.id).concat(n);}
 if(JSON.stringify(p.animation)!==JSON.stringify(baseline.animation))issues.push('Cinematic timeline: runtime event adapter required; complete timeline is preserved in this checkpoint.');
 if(JSON.stringify(p.spinMotion)!==JSON.stringify(baseline.spinMotion))issues.push('Reel motion: runtime adapter required; settings are preserved in this checkpoint.');
 validateDesign(registry,p.gameId,document);return{document,issues};
}
export async function localExistingCheckpoint(project){const p=validateExisting(project),db=await existingDB();return new Promise((resolve,reject)=>{const tx=db.transaction('checkpoints','readwrite'),row={id:'local_'+editorId(),created_at:Date.now(),project:p};tx.objectStore('checkpoints').put(row);tx.oncomplete=()=>{db.close();resolve(row);};tx.onerror=()=>{db.close();reject(tx.error);};});}
export async function localExistingHistory(){const db=await existingDB();return new Promise((resolve,reject)=>{const tx=db.transaction('checkpoints','readonly'),r=tx.objectStore('checkpoints').getAll();r.onsuccess=()=>resolve(r.result.sort((a,b)=>b.created_at-a.created_at));tx.oncomplete=()=>db.close();tx.onerror=()=>reject(tx.error);});}
function existingDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open('xdplay-existing-studio-checkpoints',1);r.onupgradeneeded=()=>r.result.createObjectStore('checkpoints',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
