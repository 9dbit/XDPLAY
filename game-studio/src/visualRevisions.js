import {projectStorageKey} from "./projectRegistry.js";
const key=id=>"xdplay-studio-visual-revisions-v1:"+id;
const maxCount=8,maxBytes=1800000;
export function listRevisions(id,storage=localStorage){
 if(!projectStorageKey(id,storage))return [];
 try{const rows=JSON.parse(storage.getItem(key(id))||"[]");return Array.isArray(rows)?rows.filter(x=>x&&x.projectId===id&&typeof x.id==="string"&&typeof x.createdAt==="string"&&x.visual&&typeof x.visual==="object").slice(0,maxCount):[];}catch{return [];}
}
export function saveRevision(id,visual,storage=localStorage,clock=()=>new Date(),uuid=()=>crypto.randomUUID()){
 if(!projectStorageKey(id,storage))throw Error("No available visual adapter.");
 const entry={id:uuid(),projectId:id,createdAt:clock().toISOString(),visual};
 const rows=[entry,...listRevisions(id,storage)].slice(0,maxCount);
 const payload=JSON.stringify(rows);if(new TextEncoder().encode(payload).length>maxBytes)throw Error("Revision history size limit exceeded. Export a JSON copy instead.");
 storage.setItem(key(id),payload);return rows;
}
export function deleteRevision(id,rid,storage=localStorage){
 const rows=listRevisions(id,storage).filter(x=>x.id!==rid);storage.setItem(key(id),JSON.stringify(rows));return rows;
}
const finite=v=>typeof v==="number"&&Number.isFinite(v);
const rectOK=r=>r&&["x","y","width","height"].every(k=>finite(r[k]))&&r.width>0&&r.height>0&&Math.abs(r.x)<=10000&&Math.abs(r.y)<=10000&&r.width<=10000&&r.height<=10000;
export function snapshotVisual(project,isAtlantis){
 // Only visual properties. Never store economy, operator secrets, wallet or runtime state.
 return {layers:project.layers.map(l=>{const {id,name,type,x,y,width,height,mobile,opacity,visible,locked,fill,text,rotate,asset,src}=l;return {id,name,type,x,y,width,height,mobile,opacity,visible,locked,fill,text,rotate,asset,...(!isAtlantis&&src?{src}: {})};}),canvas:{...project.canvas},...(isAtlantis?{animation:project.animation}: {})};
}
export function restoreVisual(project,visual,isAtlantis){
 if(!visual||!Array.isArray(visual.layers)||visual.layers.length>128||!visual.canvas)throw Error("Invalid visual revision.");
 const canvas={...project.canvas};
 for(const k of ["grid","background","gridSize","gridOpacity","zoom","snap","device"])if(visual.canvas[k]!==undefined)canvas[k]=visual.canvas[k];
 if(!["clean","dots","squares"].includes(canvas.grid)||!/^#[0-9a-f]{6}$/i.test(canvas.background)||!finite(canvas.zoom)||canvas.zoom<25||canvas.zoom>160||!finite(canvas.gridSize)||canvas.gridSize<8||canvas.gridSize>100||!finite(canvas.gridOpacity)||canvas.gridOpacity<0||canvas.gridOpacity>100||typeof canvas.snap!=="boolean"||!["desktop","mobile"].includes(canvas.device)||(isAtlantis&&canvas.device!=="mobile"))throw Error("Invalid canvas settings.");
 const seen=new Set(),existing=new Map(project.layers.map(x=>[x.id,x]));
 const layers=visual.layers.map(l=>{
  if(!l||typeof l.id!=="string"||seen.has(l.id)||!["image","background","text","button","reels"].includes(l.type)&&!existing.has(l.id)||typeof l.name!=="string"||!rectOK(l)||l.mobile&&!rectOK(l.mobile)||!finite(l.opacity)||l.opacity<0||l.opacity>100||typeof l.visible!=="boolean"||typeof l.locked!=="boolean")throw Error("Invalid component revision.");
  seen.add(l.id);const base=existing.get(l.id);
  if(isAtlantis&&(!base||l.asset!==base.asset||l.type!==base.type||!rectOK(l.mobile)))throw Error("Unmapped Atlantis component.");
  if(!isAtlantis&&l.src&&!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(l.src))throw Error("Unsupported imported image.");
  if(l.fill!==undefined&&!/^#[0-9a-f]{6}$/i.test(l.fill))throw Error("Invalid fill.");
  if(l.text!==undefined&&(typeof l.text!=="string"||l.text.length>1000))throw Error("Invalid text.");
  if(l.rotate!==undefined&&!finite(l.rotate))throw Error("Invalid rotation.");
  const {src,...rest}=l;
  return isAtlantis?{...base,...rest,src:base.src}:{...rest,...(src?{src}: {})};
 });
 if(isAtlantis&&(layers.length!==existing.size||[...existing.keys()].some(k=>!seen.has(k))))throw Error("Missing Atlantis components.");
 return {...project,layers,canvas,...(isAtlantis?{animation:visual.animation}: {})};
}
