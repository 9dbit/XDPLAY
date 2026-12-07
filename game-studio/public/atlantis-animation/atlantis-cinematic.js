/* Alpha 15: presentation-only, same-origin cinematic layers. Existing art is always the fallback. */
(()=>{
  'use strict';
  if(window.SkygatePreview)return;
  const root=document.documentElement, reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const splash=document.querySelector('#bootSplash .splash-art'), spin=document.getElementById('spin');
  let suspended=false, splashLayer=null, oceanLayer=null;
  function create(host,file,role,loop){
    if(!host)return null;
    const video=document.createElement('video');
    video.className='atl-cinematic-video atl-cinematic-'+role;
    video.muted=true;video.defaultMuted=true;video.playsInline=true;video.loop=loop;
    video.setAttribute('muted','');video.setAttribute('playsinline','');video.setAttribute('webkit-playsinline','');
    video.setAttribute('aria-hidden','true');video.tabIndex=-1;video.preload='none';video.disablePictureInPicture=true;
    let failed=false, active=false, started=false;
    const hide=()=>{video.dataset.cinematicReady='false';delete host.dataset.atlCinematic;};
    video.addEventListener('playing',()=>{if(active){video.dataset.cinematicReady='true';host.dataset.atlCinematic=role;started=true;}});
    video.addEventListener('error',()=>{failed=true;hide();});
    video.addEventListener('waiting',()=>{if(!started)hide();});
    host.append(video);
    const recovery=window.AtlantisAmbientLoop?.attach(video,{allowed:()=>active&&!failed&&!document.hidden&&!reduced.matches,onFailure:hide});
    return {host,video,show(on){
      active=on&&!failed;
      if(!active){recovery?.cancel();video.pause();hide();return;}
      if(!video.getAttribute('src'))video.src='assets/cinematic/'+file;
      if(!loop&&video.ended){video.dataset.cinematicReady='true';host.dataset.atlCinematic=role;return;}
      if(!video.paused)return;
      video.play().catch(()=>{hide();});
    }};
  }
  function sync(){
    const state=root.dataset.boot;
    const quality=root.dataset.animationQuality;
    const allowed=!suspended&&!document.hidden&&!reduced.matches&&!navigator.connection?.saveData&&quality!=='BATTERY_SAVER'&&!spin?.classList.contains('battery-saver');
    if(!splashLayer&&splash)splashLayer=create(splash,'atlantis-splash-alpha15.mp4','splash',false);
    splashLayer?.show(allowed&&state!=='entered'&&state!=='error');
    if(state==='entered'){
      const sky=document.querySelector('.game .published-layer[data-layer="sky"]');
      const still=sky?.querySelector('img');
      const original=still&&/\/assets\/custom\/atlantis-background\.webp$/.test(new URL(still.getAttribute('src')||'',location.href).pathname);
      if(original&&sky!==oceanLayer?.host){oceanLayer?.show(false);oceanLayer=create(sky,'atlantis-ocean-extended-alpha17.mp4','ocean',true);window.AtlantisRefinement?.mountOcean(sky,n=>'assets/alpha23/'+n);}
      oceanLayer?.show(allowed&&!!original);
    }else oceanLayer?.show(false);
  }
  const observer=new MutationObserver(sync);
  observer.observe(root,{attributes:true,attributeFilter:['data-boot','data-animation-quality']});
  if(spin)observer.observe(spin,{attributes:true,attributeFilter:['class']});
  reduced.addEventListener('change',sync);
  navigator.connection?.addEventListener?.('change',sync);
  document.addEventListener('visibilitychange',sync);
  window.addEventListener('pagehide',()=>{suspended=true;sync();});
  window.addEventListener('pageshow',()=>{suspended=false;sync();});
  Promise.resolve(window.SkygateReleaseReady).then(sync).catch(()=>{});
  sync();
})();
