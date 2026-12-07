import React,{useEffect,useRef,useState} from 'react';
import './ambient-loop.js';
import './atlantis-refinement.js';
const root=import.meta.env.BASE_URL+'atlantis-animation/assets/';
const symbols=['crown','hourglass','ring','chalice','ruby','amethyst','topaz','emerald','sapphire','scatter','orb'];
const art=Object.fromEntries(symbols.map(x=>[x,x]));
const label=Object.fromEntries(symbols.map(x=>[x,x]));
const cascadeArt=Object.fromEntries(['edge','burst','firework'].map(x=>[x,root+'ui/fx_'+x+'.webp']));
// A deterministic visual fixture. No real outcome, credit, RNG or wager is created.
const fixture=(ids,revision)=>ids.map((kind,i)=>({id:i+revision*30+1,kind,multiplier:kind==='orb'?2:undefined}));
export function AtlantisReelPreview({layer,spinIteration,motion,mode='normal'}){
 const host=useRef(null),renderer=useRef(null),last=useRef(spinIteration);
 useEffect(()=>{
  const r=new window.SkygateReels(host.current,{asset:p=>root+p,art,label,motion,cascadeArt});
  renderer.current=r;r.render(fixture(layer.initialGrid,0));last.current=spinIteration;
  const cancel=()=>{if(document.hidden)r.cancel();};
  document.addEventListener('visibilitychange',cancel);
  return()=>{document.removeEventListener('visibilitychange',cancel);r.cancel();renderer.current=null;};
 },[layer.initialGrid]);
 useEffect(()=>{if(renderer.current)renderer.current.motion=motion;},[motion]);
 useEffect(()=>{
  const r=renderer.current;if(!r||last.current===spinIteration)return;last.current=spinIteration;
  const ids=layer.initialGrid.map((_,i)=>symbols[(i*7+spinIteration*3)%symbols.length]);
  void r.spin(fixture(ids,spinIteration),{quick:mode==='quick',turbo:mode==='turbo',reduced:matchMedia('(prefers-reduced-motion: reduce)').matches});
 },[spinIteration,mode,layer.initialGrid]);
 return <div ref={host} className="reels atlantis-preview-grid atl-shared-reels" data-renderer="shared-alpha21" style={{background:layer.fill}}/>;
}
export function AtlantisOceanPreview({layer}){
 const ref=useRef(null),[ready,setReady]=useState(false);
 useEffect(()=>{
  const v=ref.current,stage=v.closest('[data-atl-motion-paused]'),mq=matchMedia('(prefers-reduced-motion: reduce)');
  const cleanupOcean=window.AtlantisRefinement.mountOcean(v.parentElement,n=>root+'alpha23/'+n);
  const allowed=()=>!document.hidden&&!mq.matches&&!navigator.connection?.saveData&&stage?.dataset.atlMotionPaused!=='true';
  const recovery=window.AtlantisAmbientLoop.attach(v,{allowed,onFailure:()=>setReady(false)});
  const sync=()=>{if(!allowed()){recovery.cancel();v.pause();setReady(false);return;}v.play().catch(()=>setReady(false));};
  const observer=new MutationObserver(sync);if(stage)observer.observe(stage,{attributes:true,attributeFilter:['data-atl-motion-paused']});
  document.addEventListener('visibilitychange',sync);mq.addEventListener('change',sync);navigator.connection?.addEventListener?.('change',sync);sync();
  return()=>{cleanupOcean();recovery.dispose();observer.disconnect();document.removeEventListener('visibilitychange',sync);mq.removeEventListener('change',sync);navigator.connection?.removeEventListener?.('change',sync);v.pause();};
 },[layer.src]);
 return <><img alt={layer.name} draggable={false} className="stage-image atl-editor-ocean-still" src={layer.src}/><video ref={ref} className="atl-editor-ocean-video" data-ready={ready} src={root+'cinematic/atlantis-ocean-extended-alpha17.mp4'} muted playsInline loop preload="metadata" aria-hidden="true" onPlaying={()=>setReady(true)} onError={()=>setReady(false)}/></>;
}
