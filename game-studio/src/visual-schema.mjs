import {validatePresentation} from './presentation-schema.mjs';
export const fonts=['system-ui','Arial','Helvetica','Georgia','Times New Roman','Verdana','Trebuchet MS','Courier New','monospace'];
export const visualProperties={color:'color',backgroundColor:'color',borderColor:'color',fontSize:[8,160,'px'],fontFamily:fonts,fontWeight:[100,900,''],borderRadius:[0,500,'px'],opacity:[0,1,''],translateX:[-4000,4000,'px'],translateY:[-4000,4000,'px'],rotate:[-360,360,'deg'],scale:[0.1,5,''],width:[1,4000,'px'],height:[1,4000,'px'],visibility:['visible','hidden'],backgroundImage:'image'};
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
const fail=c=>{throw Object.assign(Error(c),{code:c,status:422});};
const keys=(o,allowed)=>plain(o)&&Object.keys(o).every(k=>allowed.includes(k));
export function imageData(v){
 if(typeof v!=='string'||v.length>1400000||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v))return false;
 const s=atob(v.split(',')[1]);return v.startsWith('data:image/png')?s.startsWith('\x89PNG\r\n\x1a\n'):v.startsWith('data:image/jpeg')?s.startsWith('\xff\xd8\xff'):s.startsWith('RIFF')&&s.slice(8,12)==='WEBP';
}
export function checkProperties(v,{motion=false}={}){
 if(!plain(v))fail('INVALID_VISUAL_PROPERTIES');
 for(const [k,value]of Object.entries(v)){
  if(!Object.hasOwn(visualProperties,k)||(motion&&!['opacity','rotate','scale','translateX','translateY'].includes(k)))fail('VISUAL_PROPERTY_NOT_ALLOWED');
  const rule=visualProperties[k];
  if(rule==='color'){if(typeof value!=='string'||!/^#[a-f\d]{6}(?:[a-f\d]{2})?$/i.test(value))fail('INVALID_VISUAL_COLOR');}
  else if(rule==='image'){if(!imageData(value))fail('INVALID_VISUAL_IMAGE');}
  else if(typeof rule[0]==='string'){if(!rule.includes(value))fail('INVALID_VISUAL_OPTION');}
  else if(typeof value!=='number'||!Number.isFinite(value)||value<rule[0]||value>rule[1])fail('VISUAL_VALUE_OUT_OF_RANGE');
 }
}
export function validateDesign(registry,game,d){
 const r=registry[game];if(!r)fail('VISUAL_GAME_NOT_REGISTERED');
 const v3=d?.schema_version===3,v2=v3||d?.schema_version===2;
 if(!keys(d,v3?['schema_version','game','adapter','elements','nodes','animations','images','presentation']:v2?['schema_version','game','adapter','elements','nodes','animations']:['schema_version','game','adapter','elements'])||d.game!==game||d.adapter!==(v3?'visual-v3':v2?'visual-v2':'visual-v1')||![1,2,3].includes(d.schema_version)||!plain(d.elements)||Object.keys(d.elements).length>200)fail('INVALID_VISUAL_PACKAGE');
 for(const [key,layouts]of Object.entries(d.elements)){
  if(!Object.hasOwn(r.elements,key)||!keys(layouts,['all','mobile','desktop']))fail('INVALID_VISUAL_ELEMENT');
  for(const p of Object.values(layouts)){
   checkProperties(p);
   if(!v2){if(Object.keys(p).some(k=>['fontFamily','fontWeight','rotate','visibility'].includes(k)))fail('VISUAL_PROPERTY_NOT_ALLOWED'); const legacy={fontSize:[8,120],borderRadius:[0,200],opacity:[.4,1],translateX:[-300,300],translateY:[-300,300],scale:[.5,2],width:[12,1600],height:[12,1600]}; for(const [key,value] of Object.entries(p))if(legacy[key]&&(value<legacy[key][0]||value>legacy[key][1]))fail('VISUAL_VALUE_OUT_OF_RANGE');}
  }
 }
 if(v2){
  if(!Array.isArray(d.nodes)||d.nodes.length>100||!Array.isArray(d.animations)||d.animations.length>100)fail('INVALID_VISUAL_STRUCTURE');
  const ids=new Set();
  for(const n of d.nodes){
   if(!keys(n,['id','name','type','parent','text','image','layouts'])||!/^n_[a-zA-Z0-9_-]{6,64}$/.test(n.id)||ids.has(n.id)||!['text','image','shape'].includes(n.type)||!Object.hasOwn(r.containers||{},n.parent)||typeof n.name!=='string'||n.name.length>100||!keys(n.layouts,['all','mobile','desktop']))fail('INVALID_VISUAL_NODE');
   ids.add(n.id);
   if(n.type==='text'&&(typeof n.text!=='string'||n.text.length>500))fail('INVALID_VISUAL_TEXT');
   if(n.type!=='text'&&n.text!==undefined)fail('INVALID_VISUAL_TEXT');
   if(n.type==='image'&&!(imageData(n.image)||(typeof n.image==='string'&&Object.hasOwn(r.assets||{},n.image))))fail('INVALID_VISUAL_IMAGE');
   if(n.type!=='image'&&n.image!==undefined)fail('INVALID_VISUAL_IMAGE');
   for(const p of Object.values(n.layouts)){
    if(!keys(p,['x','y',...Object.keys(visualProperties)]))fail('INVALID_NODE_LAYOUT');
    for(const k of ['x','y'])if(p[k]!==undefined&&(!Number.isFinite(p[k])||Math.abs(p[k])>4000))fail('INVALID_NODE_LAYOUT');
    const {x,y,...props}=p;checkProperties(props);
   }
  }
  const targets=new Set();
  for(const a of d.animations){
   if(!keys(a,['target','from','to','duration','delay','iterations','easing','direction'])||targets.has(a.target)||(!Object.hasOwn(r.elements,a.target)&&!(a.target?.startsWith('node:')&&ids.has(a.target.slice(5)))))fail('INVALID_VISUAL_ANIMATION');
   targets.add(a.target);checkProperties(a.from,{motion:true});checkProperties(a.to,{motion:true});
   if(!Number.isInteger(a.duration)||a.duration<100||a.duration>30000||!Number.isInteger(a.delay)||a.delay<0||a.delay>30000||!Number.isInteger(a.iterations)||a.iterations<1||a.iterations>100||!['linear','ease','ease-in','ease-out','ease-in-out'].includes(a.easing)||!['normal','alternate'].includes(a.direction))fail('INVALID_VISUAL_ANIMATION');
  }
 }
 if(v3){
  const validImage=v=>imageData(v)||(typeof v==='string'&&Object.hasOwn(r.assets||{},v));
  if(d.images!==undefined){if(!plain(d.images)||Object.keys(d.images).length>100)fail('INVALID_VISUAL_IMAGES');for(const [id,value]of Object.entries(d.images))if(!Object.hasOwn(r.assets||{},id)||!validImage(value))fail('INVALID_VISUAL_IMAGE');}
  if(d.presentation!==undefined)validatePresentation(game,d.presentation,registry,validImage);
 }
 if(new TextEncoder().encode(JSON.stringify(d)).length>2*1024*1024)fail('VISUAL_PACKAGE_TOO_LARGE');
 return JSON.parse(JSON.stringify(d));
}
export function propertyCSS(v,important=true){
 const out=[],suffix=important?' !important':'';
 for(const [name,value]of Object.entries(v)){
  if(['translateX','translateY'].includes(name))continue;
  const rule=visualProperties[name];const prop=name==='x'?'left':name==='y'?'top':name.replace(/[A-Z]/g,c=>'-'+c.toLowerCase());
  out.push(prop+':'+(name==='backgroundImage'?'url("'+value+'")':name==='fontFamily'?(['system-ui','monospace'].includes(value)?value:'"'+value+'"'):value+(name==='x'||name==='y'?'px':Array.isArray(rule)&&typeof rule[0]==='number'?rule[2]:''))+suffix);
 }
 if(v.translateX!==undefined||v.translateY!==undefined)out.push('translate:'+(v.translateX??0)+'px '+(v.translateY??0)+'px'+suffix);
 return out.join(';');
}
export function compileDesign(registry,game,input){
 const d=validateDesign(registry,game,input),r=registry[game];let css='';
 const block=(selector,layouts,target)=>{const animation=d.animations?.find(a=>a.target===target),moving=new Set(animation?[...Object.keys(animation.from),...Object.keys(animation.to)]:[]);for(const [layout,p]of Object.entries(layouts)){const fixed=Object.fromEntries(Object.entries(p).filter(([k])=>!moving.has(k))),motion=Object.fromEntries(Object.entries(p).filter(([k])=>moving.has(k)));const rules=[propertyCSS(fixed),propertyCSS(motion,false)].filter(Boolean).join(';');if(!rules)continue;const s=selector+'{'+rules+'}';css+=layout==='all'?s:'@media '+(layout==='mobile'?'(max-width:767px)':'(min-width:768px)')+'{'+s+'}';}};
 for(const [key,layouts]of Object.entries(d.elements))block(r.elements[key],layouts,key);
 const nodes=(d.nodes||[]).map(n=>{const selector='[data-xdvisual-node="'+n.id+'"]';css+=selector+'{position:absolute;pointer-events:none;box-sizing:border-box;overflow:hidden;white-space:pre-wrap;object-fit:contain}';block(selector,n.layouts,'node:'+n.id);return{id:n.id,type:n.type,parent:r.containers[n.parent],text:n.text,src:n.type==='image'?(r.assets[n.image]?.url||n.image):undefined};});
 (d.animations||[]).forEach((a,i)=>{const selector=a.target.startsWith('node:')?'[data-xdvisual-node="'+a.target.slice(5)+'"]':r.elements[a.target],name='xdvisual_'+game.replaceAll('-','_')+'_'+i;css+='@keyframes '+name+'{from{'+propertyCSS(a.from,false)+'}to{'+propertyCSS(a.to,false)+'}}'+selector+'{animation:'+name+' '+a.duration+'ms '+a.easing+' '+a.delay+'ms '+a.iterations+' '+a.direction+' both !important}@media(prefers-reduced-motion:reduce){'+selector+'{animation:none !important}}';});
 const result={css,nodes};
 if(d.images&&Object.keys(d.images).length)result.images=Object.entries(d.images).map(([key,value])=>({match:r.assets[key].url,src:r.assets[value]?.url||value}));
 if(d.presentation&&Object.keys(d.presentation).length){result.presentation=validatePresentation(game,d.presentation,registry,v=>imageData(v)||Object.hasOwn(r.assets||{},v));for(const l of Object.values(result.presentation.layers||{}))if(l.image)l.image=r.assets[l.image]?.url||l.image;}
 return result;
}
