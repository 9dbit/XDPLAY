import registry from './visual-registry.json' with {type:'json'};
import {validateDesign} from './visual-schema.mjs';
export const format='xdplay.studio.project.v2';
export const canonical=v=>JSON.stringify(sort(v));
function sort(v){return Array.isArray(v)?v.map(sort):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sort(v[k])])):v;}
export const freshDesign=game=>({schema_version:2,game,adapter:'visual-v2',elements:{},nodes:[],animations:[]});
export function upgradeDesign(d){return {...structuredClone(d),schema_version:2,adapter:'visual-v2',nodes:d.nodes||[],animations:d.animations||[]};}
export const defaultWorkspace=()=>({canvas:{device:'mobile',zoom:75,grid:'clean',snap:false,scene:'game'},audio:[],economy:{minBet:1,maxBet:100,rows:3,reels:5,paylines:20,targetRtp:96},brand:{name:'',description:'',url:'',accent:'#0d99ff'}});
export function newProject(game,design=freshDesign(game)){
 return{format,id:'project_'+crypto.randomUUID(),name:registry[game].name+' design',game,design:upgradeDesign(design),workspace:defaultWorkspace(),remoteCheckpoint:null};
}
export function validateProject(p){
 if(!p||p.format!==format||!registry[p.game]||!/^[a-zA-Z0-9_-]{6,100}$/.test(p.id)||typeof p.name!=='string'||!p.name.trim()||p.name.length>100)throw Error('Choose a valid Universal Studio project bundle.');
 validateDesign(registry,p.game,p.design);
 const w=p.workspace||defaultWorkspace();
 if(!w||typeof w!=='object'||Array.isArray(w)||JSON.stringify(w).length>12*1024*1024)throw Error('Workspace exceeds 12 MB.');
 if(Object.keys(w).some(k=>!['canvas','audio','economy','brand'].includes(k)))throw Error('Unknown workspace section.');
 if(w.canvas&&(!['mobile','desktop','tablet'].includes(w.canvas.device)||!Number.isFinite(w.canvas.zoom)||w.canvas.zoom<25||w.canvas.zoom>200||!['clean','grid','dots'].includes(w.canvas.grid)||typeof w.canvas.snap!=='boolean'||w.canvas.scene&&!['game','splash'].includes(w.canvas.scene)))throw Error('Invalid canvas settings.');
 if(w.economy&&Object.values(w.economy).some(v=>typeof v!=='number'||!Number.isFinite(v)))throw Error('Invalid economy planning values.');
 if(w.brand&&(['name','description','url'].some(k=>typeof w.brand[k]!=='string'||w.brand[k].length>500)||!/^#[a-f0-9]{6}$/i.test(w.brand.accent)))throw Error('Invalid brand workspace.');
 if(w.audio&&(!Array.isArray(w.audio)||w.audio.length>32))throw Error('Invalid audio tracks.');
 for(const t of w.audio||[]){if(typeof t.id!=='string'||typeof t.name!=='string'||t.name.length>100||!Number.isFinite(t.volume)||t.volume<0||t.volume>100||t.src&&(!/^data:audio\/(mpeg|mp3|wav|x-wav|ogg|webm);base64,[A-Za-z0-9+/]+={0,2}$/.test(t.src)||t.src.length>11e6))throw Error('Invalid local audio track.');}
 return {...structuredClone(p),design:upgradeDesign(p.design),workspace:{...defaultWorkspace(),...w,canvas:{...defaultWorkspace().canvas,...w.canvas}},remoteCheckpoint:p.remoteCheckpoint||null};
}
export function resizeRect(r,corner,dx,dy,lockRatio=false){
 const east=corner.includes('e'),south=corner.includes('s');let width=Math.max(1,r.width+(east?dx:-dx)),height=Math.max(1,r.height+(south?dy:-dy));
 if(lockRatio){const ratio=r.width/r.height;if(Math.abs(dx)>Math.abs(dy))height=width/ratio;else width=height*ratio;}
 return{x:east?r.x:r.x+r.width-width,y:south?r.y:r.y+r.height-height,width:Math.min(4000,width),height:Math.min(4000,height)};
}
export function economyErrors(e){const errors=[];if(!(e.minBet>0))errors.push('Minimum bet must be positive.');if(!(e.maxBet>=e.minBet))errors.push('Maximum bet must be at least minimum bet.');for(const k of ['rows','reels','paylines'])if(!Number.isInteger(e[k])||e[k]<1||e[k]>100)errors.push(k+' must be an integer from 1 to 100.');if(!Number.isFinite(e.targetRtp)||e.targetRtp<0||e.targetRtp>100)errors.push('Target RTP must be between 0 and 100.');return errors;}
const dbName='xdplay-studio-projects-v2';
function db(){return new Promise((resolve,reject)=>{const r=indexedDB.open(dbName,1);r.onupgradeneeded=()=>{r.result.createObjectStore('projects',{keyPath:'id'});r.result.createObjectStore('checkpoints',{keyPath:'id'});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function useStore(store,mode,fn){const d=await db();try{return await new Promise((resolve,reject)=>{const tx=d.transaction(store,mode),r=fn(tx.objectStore(store));let value;r.onsuccess=()=>value=r.result;tx.oncomplete=()=>resolve(value);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}finally{d.close();}}
export const files=()=>useStore('projects','readonly',s=>s.getAll());
export const checkpoints=async id=>(await useStore('checkpoints','readonly',s=>s.getAll())).filter(c=>c.project.id===id).sort((a,b)=>b.created_at-a.created_at);
export async function saveCheckpoint(project,label){
 const p=validateProject(project),cp={id:'checkpoint_'+crypto.randomUUID(),created_at:Date.now(),label:label||'Saved checkpoint',project:p};
 await useStore('checkpoints','readwrite',s=>s.put(cp));await useStore('projects','readwrite',s=>s.put({...p,saved_at:cp.created_at}));return cp;
}
export async function importCheckpoints(p,history=[]){for(const cp of history.slice(0,100)){if(cp.project?.id!==p.id||!Number.isFinite(cp.created_at))continue;try{await useStore('checkpoints','readwrite',s=>s.put({...cp,project:validateProject(cp.project)}));}catch{}}await useStore('projects','readwrite',s=>s.put(validateProject(p)));}
