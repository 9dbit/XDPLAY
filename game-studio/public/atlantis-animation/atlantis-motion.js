/* Alpha 04 shared raster player. No math, input or credit access. */
(()=>{
  const frames=24, durationMs=3600;
  function mount(host, image, asset){
    if(!host||!image||host.dataset.atlMotionMounted)return ()=>{};
    host.dataset.atlMotionMounted='true';
    const stage=document.createElement('span');stage.className='atl-motion-stage';stage.setAttribute('aria-hidden','true');
    const art=document.createElement('span');art.className='atl-motion-art';
    const sprite=document.createElement('span');sprite.className='atl-motion-sprite';
    const light=document.createElement('span');light.className='atl-motion-glint';
    art.append(sprite,light);stage.append(art);host.append(stage);
    host.classList.add('atl-motion-host');image.classList.add('atl-motion-static');
    const source=asset('ui/motion_guardian.webp'), glow=asset('ui/motion_trident_glint.webp');
    let alive=true, loaded=false;
    const loader=new Image();
    loader.onload=()=>{
      if(!alive)return;
      sprite.style.backgroundImage='url('+JSON.stringify(source)+')';
      light.style.backgroundImage='url('+JSON.stringify(glow)+')';
      loaded=true;host.classList.add('atl-motion-ready');
    };
    loader.onerror=()=>{if(alive)host.dataset.atlMotionMounted='unavailable'};
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    const sync=()=>{if(!loaded&&!reduced.matches&&!loader.getAttribute('src'))loader.src=source};
    sync();reduced.addEventListener('change',sync);
    return ()=>{
      alive=false;reduced.removeEventListener('change',sync);loader.onload=loader.onerror=null;
      stage.remove();host.classList.remove('atl-motion-host','atl-motion-ready');image.classList.remove('atl-motion-static');delete host.dataset.atlMotionMounted;
    };
  }
  window.AtlantisMotion=Object.freeze({mount,frames,durationMs});
})();
