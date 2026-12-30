import './cinematic-model.mjs';
import manifest from './cinematic-manifest.json' with {type:'json'};
const plain=v=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const keys=(v,ks)=>plain(v)&&Object.keys(v).every(k=>ks.includes(k));
const fail=()=>{throw Object.assign(Error('INVALID_PRESENTATION_PACKAGE'),{code:'INVALID_PRESENTATION_PACKAGE'});};
export function validatePresentation(game,p,registry,validImage){
 if(game!=='empire-of-atlantis'||!keys(p,['layers','cinematic','spinMotion']))fail();
 if(p.layers!==undefined){
  if(!plain(p.layers)||Object.keys(p.layers).length>100)fail();
  for(const [id,l]of Object.entries(p.layers)){
   const native=registry[game].legacy_layers?.[id];
   if(!native||!keys(l,['x','y','w','h','opacity','rotate','visible','z','font','fontFamily','color','text','image']))fail();
   for(const [k,v]of Object.entries(l)){
    if(['x','y','w','h','opacity','rotate','z','font'].includes(k)){
     const range={x:[-2160,4320],y:[-3840,7680],w:[1,4320],h:[1,7680],opacity:[0,100],rotate:[-360,360],z:[0,100],font:[1,440]}[k];
     if(!Number.isFinite(v)||v<range[0]||v>range[1])fail();
    }else if(k==='visible'){if(typeof v!=='boolean')fail();}
    else if(k==='color'){if(typeof v!=='string'||!/^#[a-f\d]{6}$/i.test(v))fail();}
    else if(k==='fontFamily'){if(!['system-ui','Arial','Helvetica','Georgia','Times New Roman','Verdana','Trebuchet MS','Courier New','monospace'].includes(v))fail();}
    else if(k==='text'){if(!native.text||typeof v!=='string'||v.length>200)fail();}
    else if(k==='image'){if(!native.image||!validImage(v))fail();}
   }
  }
 }
 if(p.cinematic!==undefined){
  const a=p.cinematic;
  if(!keys(a,['schema','gameId','version','assetVersion','durationMs','loopRange','tracks','bindings']))fail();
  try{p={...p,cinematic:globalThis.XDAnimationModel.validateProject(a,manifest)};}catch{fail();}
 }
 if(p.spinMotion!==undefined){if(!keys(p.spinMotion,['normalMs','quickMs','turboMs']))fail();for(const n of Object.values(p.spinMotion))if(!Number.isInteger(n)||n<400||n>4000)fail();}
 return JSON.parse(JSON.stringify(p));
}
