/* Alpha 14: raster-safe ambient Atlantis effects. Decorative only; no gameplay state access. */
(()=>{
  const root=document.documentElement;
  const points=[
    [12,18,3,"11s","-2s"],[26,34,2,"14s","-7s"],[84,16,3,"13s","-4s"],
    [73,42,2,"10s","-3s"],[9,61,3,"15s","-9s"],[92,57,2,"12s","-6s"],
    [34,78,3,"16s","-11s"],[64,87,2,"13s","-5s"],[48,24,2,"12s","-8s"],
    [57,54,3,"14s","-1s"],[18,88,2,"10s","-4s"],[88,82,3,"15s","-10s"],
    [41,44,2,"11s","-5s"],[69,27,2,"16s","-12s"]
  ];
  let observer=null;
  const sync=()=>{root.dataset.atlantisHidden=String(document.hidden);};
  function mount(){
    const scene=document.querySelector(".game .published-scene");
    if(!scene||scene.querySelector(":scope > .atlantis-atmosphere"))return false;
    const atmosphere=document.createElement("div");
    atmosphere.className="atlantis-atmosphere";
    atmosphere.setAttribute("aria-hidden","true");
    const caustic=document.createElement("span");
    caustic.className="atlantis-caustic";
    const field=document.createElement("span");
    field.className="atlantis-particle-field";
    for(const [x,y,size,duration,delay] of points){
      const particle=document.createElement("span");
      particle.className="atlantis-particle";
      particle.style.setProperty("--x",x+"%");
      particle.style.setProperty("--y",y+"%");
      particle.style.setProperty("--s",size+"px");
      particle.style.setProperty("--d",duration);
      particle.style.setProperty("--delay",delay);
      field.append(particle);
    }
    atmosphere.append(caustic,field);
    const sky=scene.querySelector('.published-layer[data-layer="sky"],[data-layer-id="sky"]');
    if(sky&&sky.parentNode===scene)sky.after(atmosphere);
    else scene.prepend(atmosphere);
    return true;
  }
  function start(){
    sync();
    if(mount()){observer?.disconnect();observer=null;return;}
    const target=document.querySelector(".game")||document.body;
    if(!observer&&target&&window.MutationObserver){
      observer=new MutationObserver(()=>{
        if(mount()){observer.disconnect();observer=null;}
      });
      observer.observe(target,{childList:true,subtree:true});
    }
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});
  else start();
  document.addEventListener("visibilitychange",sync);
  window.addEventListener("pageshow",start);
  window.addEventListener("pagehide",()=>{observer?.disconnect();observer=null;});
})();
