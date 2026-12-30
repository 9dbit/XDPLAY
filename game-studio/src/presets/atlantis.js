import animationManifest from './animation-manifest.json';
import animationDefault from './animation-project.json';
import baseProject from './atlantis-project.json';
import manifest from './atlantis-manifest.json';
export const ATLANTIS_GAME='empire-of-atlantis';
export const ATLANTIS_VIEWPORT=Object.freeze({width:393,height:852});
export const ATLANTIS_RUNTIME='https://empire-of-atlantis-staging.up.railway.app/play/';
const sx=393/1080,sy=852/1920;
const base=import.meta.env.BASE_URL+'presets/empire-of-atlantis/';
const assetMap=Object.fromEntries(Object.keys(manifest.assets).map(n=>['custom/atlantis-'+n+'.webp',base+n+'.webp']));
for(const [n,p] of Object.entries(manifest.controls))assetMap['ui/'+n+'.webp']=base+p;
export const ATLANTIS_SPIN_DEFAULT=Object.freeze({...baseProject.spinMotion});
export const normalizeAtlantisSpinMotion=motion=>Object.fromEntries(Object.entries(ATLANTIS_SPIN_DEFAULT).map(([k,v])=>[k,Number.isInteger(motion?.[k])&&motion[k]>=400&&motion[k]<=4000?motion[k]:v]));
export const atlantisAudioUrl=base+'audio/atlantis_abyss_loop.wav';
export const symbolAssets=Object.fromEntries(Object.entries(manifest.symbols).map(([k,v])=>[k,base+v.asset]));
const circle=l=>l.id==='spinbutton'||(l.kind==='circle'&&['autobtn','turbobtn'].includes(l.id)&&!['ui/auto_pill.webp','ui/speed_pill.webp'].includes(l.asset));
import './atlantis-refinement.js';
const rect=l=>{const w=l.w*sx;const h=circle(l)?w:l.h*sy;return {x:l.x*sx,y:circle(l)?(l.y+l.h/2)*sy-h/2:l.y*sy,width:w,height:h};};
const captions={spinbutton:'SPIN',buybtn:'BUY SPIN',antebtn:'BONUS BOOSTER'};
const boundText=new Set(['winamount','credits','betlabel']);
const round=n=>Math.round(n*1000)/1000;
const known=new Map(baseProject.layers.map(l=>[l.id,l]));
function checkLayer(l,b){
 if(!l||l.kind!==b.kind||l.asset!==b.asset)throw Error('Unknown layer or artwork: '+b.id);
 if(![l.x,l.y,l.w,l.h,l.opacity,l.rotate].every(Number.isFinite)||l.w<4||l.h<4||l.opacity<0||l.opacity>100||l.x< -1080||l.y< -1920||l.x>2160||l.y>3840||l.w>2160||l.h>3840)throw Error('Invalid bounds: '+b.id);
 if(typeof l.visible!=='boolean'||typeof l.locked!=='boolean')throw Error('Invalid layer flags: '+b.id);
 if(l.color!=null&&!/^#[0-9a-f]{6}$/i.test(l.color))throw Error('Invalid color: '+b.id);
 if(l.text!=null&&(typeof l.text!=='string'||l.text.length>200))throw Error('Invalid text: '+b.id);
}
export function importAtlantisProject(input,brand){
 if(input?.schema!==baseProject.schema||input?.virtualCreditsOnly!==true||!/^Empire of Atlantis(?:\s|$)/.test(input?.projectName||''))throw Error('Choose an Empire of Atlantis virtual-credit engine project.');
 if(!Array.isArray(input.layers)||input.layers.length!==known.size||new Set(input.layers.map(l=>l.id)).size!==known.size)throw Error('Expected the 22 mapped engine layers.');
 const byId=new Map(input.layers.map(l=>[l.id,l]));
 const project=structuredClone(baseProject);
 for(const b of project.layers){
  const l=byId.get(b.id);if(l?.asset?.startsWith('ui/')&&l.asset.endsWith('.svg')&&b.asset?.startsWith('ui/')){l.asset=b.asset;}if(l&&((l.id==='autobtn'&&l.asset==='ui/auto.webp')||(l.id==='turbobtn'&&l.asset==='ui/turbo.webp'))){l.asset=b.asset;}checkLayer(l,b);
  // Only supported visual fields enter the local draft. Never import economy, math, executable media or runtime state.
  for(const k of ['x','y','w','h','opacity','rotate','visible','locked'])b[k]=l[k];
  if(!boundText.has(b.id)&&(b.kind==='text'||b.kind==='circle')){if(l.color!=null)b.color=l.color;if(l.text!=null)b.text=l.text;}
 }
 project.spinMotion=normalizeAtlantisSpinMotion(input.spinMotion);
 project.animation=window.XDAnimationModel.validateProject(input.animation||animationDefault,animationManifest);
 return createAtlantisDraft(brand,project);
}
export function createAtlantisDraft(brand,project=baseProject){
 const originalRects=Object.fromEntries(project.layers.map(l=>[l.id,rect(l)]));
 const square=window.AtlantisRefinement.squareLayout(originalRects);
 const layers=project.layers.map(l=>{
  const r=square?.[l.id]||originalRects[l.id],type=l.kind==='grid'?'reels':l.asset?'image':l.kind==='text'?'text':'button';
  return {id:l.id,name:l.name,type,...r,mobile:{...r},opacity:l.opacity,visible:l.visible,locked:l.locked,fill:l.kind==='grid'?'#06101c':l.color||'#f5d18a',text:l.id==='credits'?project.credit.toLocaleString('en-US',{minimumFractionDigits:2}):l.id==='betlabel'?project.bet.toFixed(2):l.text||'',z:l.z,rotate:l.rotate,atlas:l.kind==='grid',asset:l.asset,src:assetMap[l.asset],caption:captions[l.id],fontSize:(l.font||40)*sx,initialGrid:baseProject.grid,engineCircle:circle(l),engineW:l.w,engineH:l.h};
 });
 return {spinMotion:normalizeAtlantisSpinMotion(project.spinMotion),animation:window.XDAnimationModel.validateProject(project.animation||animationDefault,animationManifest),gameId:ATLANTIS_GAME,adapterVersion:2,name:'Empire of Atlantis',canvas:{device:'mobile',grid:'clean',background:'#23252a',gridSize:24,gridOpacity:28,zoom:75,snap:false},layers,audio:project.tracks.map(t=>({id:t.id,name:t.name,volume:t.volume,muted:false,loop:!!t.loop,rate:1,start:0,end:0})),economy:{minBet:.2,maxBet:300,paylines:0,reels:6,rows:5,targetRtp:0},brand:{...brand,name:'Empire of Atlantis',shortName:'Atlantis',color:'#cba45b',background:'#06101c',description:'Original Atlantean art. Virtual-credit visual preview only.'}};
}
export function exportAtlantisProject(draft){
 if(draft?.gameId!==ATLANTIS_GAME||draft.adapterVersion!==2)throw Error('Wrong adapter version');
 const out=structuredClone(baseProject);
 const byId=new Map(draft.layers.map(l=>[l.id,l]));
 if(byId.size!==out.layers.length||draft.layers.length!==out.layers.length)throw Error('Restore added or removed layers.');
 for(const l of out.layers){
  const a=byId.get(l.id);if(!a||a.asset!==l.asset)throw Error('Unmapped asset/layer '+l.id);
  const r=a.mobile;if(!r||![r.x,r.y,r.width,r.height,a.opacity].every(Number.isFinite))throw Error('Invalid geometry '+l.id);
  const w=r.width/sx;
  let h=r.height/sy,y=r.y/sy;
  if(circle(l)){if(Math.abs(r.height-r.width)>0.01)throw Error('Keep circular controls square: '+l.id);h=a.engineH*w/a.engineW;y=(r.y+r.height/2)/sy-h/2;}
  [l.x,l.y,l.w,l.h]=[r.x/sx,y,w,h].map(round);
  l.visible=!!a.visible;l.locked=!!a.locked;l.opacity=a.opacity;l.rotate=a.rotate;
  if(!boundText.has(l.id)&&(l.kind==='text'||l.kind==='circle')){if(l.color!==undefined)l.color=a.fill;if(l.text!==undefined)l.text=a.text;}
  checkLayer(l,known.get(l.id));
 }
 out.spinMotion=normalizeAtlantisSpinMotion(draft.spinMotion);
 out.animation=window.XDAnimationModel.validateProject(draft.animation||animationDefault,animationManifest);
 // The engine's published math, fixed grid, assets and audio cannot be changed by this layout bridge.
 return out;
}

export const validateAtlantisAnimation=p=>window.XDAnimationModel.validateProject(p,animationManifest);

// Migrate untouched Alpha 22 default geometry; preserve custom drafts.
const legacyRects={"reelframe":{"x":0,"y":200.3078625,"width":393,"height":419.07705625},"reels":{"x":23.985736111111112,"y":312.00018125,"width":345.9506222222222,"height":264.9231875},"winbanner":{"x":52.58449166666667,"y":259.38474375,"width":287.8310166666667,"height":45.23055},"winamount":{"x":82.96666666666667,"y":262.25625,"width":236.52777777777777,"height":39.05}};
window.AtlantisRefinementLegacyRect=(old,fresh)=>{const r=legacyRects[fresh.id];if(!r||!old.mobile||!Object.keys(r).every(k=>Math.abs(old.mobile[k]-r[k])<.05))return null;return {...fresh.mobile,mobile:{...fresh.mobile}};};

window.AtlantisRefinementCanMigrate=layers=>Object.entries(legacyRects).every(([id,r])=>{const l=layers.find(x=>x.id===id);return l?.mobile&&Object.keys(r).every(k=>Math.abs(l.mobile[k]-r[k])<.05);});

