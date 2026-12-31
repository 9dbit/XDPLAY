// Production presentation code, scoped to the isolated preview document.
// Game bootstrap, accounts, wallet, outcomes and network clients are excluded.
export default function install(document, window) {
const location=window.location, navigator=window.navigator;
const matchMedia=window.matchMedia.bind(window), getComputedStyle=window.getComputedStyle.bind(window);
const ResizeObserver=window.ResizeObserver, MutationObserver=window.MutationObserver, Image=window.Image, Event=window.Event;
const requestAnimationFrame=window.requestAnimationFrame.bind(window), cancelAnimationFrame=window.cancelAnimationFrame.bind(window);
const setTimeout=window.setTimeout.bind(window),clearTimeout=window.clearTimeout.bind(window);
const addEventListener=window.addEventListener.bind(window);
const innerHeight=window.innerHeight,innerWidth=window.innerWidth;
/* Alpha 23: existing-art ambient layers and responsive square geometry. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.AtlantisRefinement=api;})(window,function(){
 const LANES=Object.freeze([{file:'fish-1.webp',dir:'right',width:16.4,top:3.15,seconds:19,delay:-5},{file:'fish-2.webp',dir:'left',width:13.2,top:4.0,seconds:23,delay:-10},{file:'fish-3.webp',dir:'left',width:9.1,top:5.45,seconds:27,delay:-17}]);
 const adjust=(r)=>{const h=r.width*5/6;return{...r,y:r.y+r.height-h,height:h};};
 function frameRows(grid,frame){return [grid.y-frame.y,grid.height,frame.y+frame.height-grid.y-grid.height];}
 function squareLayout(rects){const g=rects.reels,f=rects.reelframe;if(!g||!f||g.width<=0||g.height<=0)return null;const rows=frameRows(g,f);if(rows[0]<0||rows[2]<0)return null;
  // Short browser viewports cannot borrow unlimited space from the hero.
  // Limit the upward shift to half the original cap; preserve the bottom anchor.
  const targetH=Math.min(g.width*5/6,g.height+rows[0]*.5),targetW=targetH*6/5,scale=targetW/g.width,delta=targetH-g.height,center=f.x+f.width/2;
  const scaled=r=>({...r,x:center+(r.x-center)*scale,width:r.width*scale});
  const grid={...scaled(g),y:g.y-delta,height:targetH},frame={...scaled(f),y:f.y-delta,height:f.height+delta};
  const banner=r=>r?{...scaled(r),y:r.y-delta}:null;
  return{reels:grid,reelframe:frame,winbanner:banner(rects.winbanner),winamount:banner(rects.winamount),rows:frameRows(grid,frame)};
 }
 function frameSliceRects(rows){if(!Array.isArray(rows)||rows.length!==3||rows.some(n=>!Number.isFinite(n)||n<0))return null;let top=0;return rows.map(height=>{const r={top,height};top+=height;return r;});}
 function image(doc,src,cls){const im=doc.createElement('img');im.src=src;im.alt='';im.draggable=false;im.className=cls;im.setAttribute('aria-hidden','true');return im;}
 function mountOcean(host,asset){if(!host||host.querySelector(':scope > .atl-independent-ocean'))return()=>{};const doc=host.ownerDocument,layer=doc.createElement('div');layer.className='atl-independent-ocean';layer.setAttribute('aria-hidden','true');
 const plate=image(doc,asset('water-plate.webp'),'atl-water-plate');layer.append(plate);
 for(let i=1;i<=3;i++){const ray=image(doc,asset('light-'+i+'.webp'),'atl-ocean-ray ray-'+i);layer.append(ray);}
 for(const [i,l]of LANES.entries()){const track=doc.createElement('span');track.className='atl-fish-track '+l.dir;track.dataset.fish=String(i+1);track.style.cssText='--fish-width:'+l.width+'%;--fish-top:'+l.top+'%;--fish-duration:'+l.seconds+'s;--fish-delay:'+l.delay+'s';track.append(image(doc,asset(l.file),'atl-fish-art'));layer.append(track);}
 // Existing particle and water art remains behind/above the independent lanes.
 const root=host.closest('.published-scene,.atlantis-stage')||host;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let alive=true,loaded=false;
 const sync=()=>{if(!alive)return;const off=document.hidden||reduced.matches||navigator.connection?.saveData||document.documentElement.dataset.animationQuality==='BATTERY_SAVER'||root.dataset.atlMotionPaused==='true'||!!host.closest('.game')?.querySelector('#spin.battery-saver');layer.dataset.paused=String(!!off);};
 const observer=new MutationObserver(sync);observer.observe(root,{attributes:true,attributeFilter:['data-atl-motion-paused']});observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-animation-quality']});const spin=host.closest('.game')?.querySelector('#spin');if(spin)observer.observe(spin,{attributes:true,attributeFilter:['class']});
 document.addEventListener('visibilitychange',sync);reduced.addEventListener('change',sync);navigator.connection?.addEventListener?.('change',sync);
 const ready=()=>{if(alive&&!loaded&&plate.complete&&plate.naturalWidth){loaded=true;layer.dataset.ready='true';}};plate.addEventListener('load',ready);host.append(layer);ready();sync();
 return()=>{alive=false;observer.disconnect();document.removeEventListener('visibilitychange',sync);reduced.removeEventListener('change',sync);navigator.connection?.removeEventListener?.('change',sync);layer.remove();};}
 function mountFrame(host,asset){if(!host)return null;const box=host.ownerDocument.createElement('div');box.className='atl-frame-slices';box.setAttribute('aria-hidden','true');box.hidden=true;for(let i=1;i<=3;i++)box.append(image(host.ownerDocument,asset('frame-'+i+'.webp'),'atl-frame-slice'));host.append(box);return box;}
 function applyScene(scene,asset){const nodes=Object.fromEntries(['reels','reelframe','winbanner','winamount'].map(id=>[id,scene.querySelector('[data-layer="'+id+'"]')]));if(!nodes.reels||!nodes.reelframe)return;const orig=nodes.reelframe.querySelector('img');if(!orig||!new URL(orig.src,location.href).pathname.endsWith('/assets/custom/atlantis-reel-frame.webp'))return;
 const initial=Object.fromEntries(Object.entries(nodes).filter(([,n])=>n).map(([id,n])=>[id,{x:parseFloat(n.style.left),y:parseFloat(n.style.top),width:parseFloat(n.style.width),height:parseFloat(n.style.height)}]));
 // Only the original paired frame/grid composition is sliced; designer custom geometry remains untouched.
 const g=initial.reels,f=initial.reelframe; if(Math.abs(g.width-88.0281)>.08||Math.abs(g.x-f.x-6.10324)>.08||Math.abs((g.y+g.height)-(f.y+f.height)+4.984)>.15)return;
 const slices=mountFrame(nodes.reelframe,asset);let ready=false;
 Promise.all([...slices.children].map(im=>im.decode())).then(()=>{ready=true;sync();}).catch(()=>slices.remove());
 function sync(){if(!ready||!scene.isConnected)return;const w=scene.clientWidth,h=scene.clientHeight;if(!w||!h)return;const px=Object.fromEntries(Object.entries(initial).map(([id,r])=>[id,{x:r.x*w/100,y:r.y*h/100,width:r.width*w/100,height:r.height*h/100}]));
 const layout=squareLayout(px);if(!layout||layout.reelframe.y<0)return;
 for(const id of Object.keys(nodes)){const r=layout[id];if(!r||!nodes[id])continue;Object.assign(nodes[id].style,{left:r.x+'px',width:r.width+'px',top:r.y+'px',height:r.height+'px'});}
 const parts=frameSliceRects(layout.rows);if(!parts)return;for(const [i,part]of parts.entries()){Object.assign(slices.children[i].style,{top:part.top+'px',height:part.height+'px'});}
 slices.hidden=false;orig.style.visibility='hidden';scene.dataset.atlSquare='true';
 }
 const observer=new ResizeObserver(sync);observer.observe(scene);sync();
 }
 return Object.freeze({LANES,adjust,frameRows,frameSliceRects,squareLayout,mountOcean,mountFrame,applyScene});
});

}
