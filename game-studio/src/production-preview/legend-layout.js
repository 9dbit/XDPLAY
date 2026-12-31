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
/* Shared PNG scene renderer. Existing DOM controls, unchanged game mathematics. */
(() => {
  'use strict';
  const binding={reels:'reels',spinbutton:'spin',winamount:'win',credits:'credits',betlabel:'betText',autobtn:'auto',turbobtn:'turbo',menubtn:'menu',soundbtn:'sound',infobtn:'help',minusbtn:'minus',plusbtn:'plus',buybtn:'buyFeature',antebtn:'anteFeature',betmenu:'betMenu',hint:'playHint'};
  const circular=new Set(['spinbutton','autobtn','turbobtn','menubtn','soundbtn','infobtn','minusbtn','plusbtn','betmenu']);
  window.LegendBallApplyLayout=(project,asset)=>{
    const game=document.querySelector('.game');
    if(game.querySelector('.legend-scene'))return;
    const scene=document.createElement('div');scene.className='published-scene legend-scene';scene.dataset.artVersion='raster-v2';
    const nodes=Object.fromEntries(Object.entries(binding).map(([k,v])=>[k,document.getElementById(v)]));
    for(const layer of project.layers){
      const wrap=document.createElement('div');wrap.className='published-layer legend-layer';wrap.dataset.layer=layer.id;
      Object.assign(wrap.style,{left:layer.x/1080*100+'%',top:layer.y/1920*100+'%',width:layer.w/1080*100+'%',height:layer.h/1920*100+'%',zIndex:layer.z,opacity:layer.opacity/100,transform:`rotate(${layer.rotate||0}deg)`,display:layer.visible===false?'none':'',color:layer.color||'#fff0bd',fontSize:(layer.font||40)/1080*100+'cqw'});
      if(circular.has(layer.id)){
        wrap.classList.add(layer.id==='spinbutton'?'published-spin-circle':'published-mode-circle');
        wrap.style.height=layer.w/1080*100+'cqw';wrap.style.top=`calc(${(layer.y+layer.h/2)/1920*100}% - ${layer.w/1080*50}cqw)`;
      }
      // Locked master UI: preserve native clickable control while the approved
      // artwork supplies its visual surface. No screenshot replaces live DOM.
      if(circular.has(layer.id) && layer.id!=='spinbutton' && layer.asset) {
        const artImage=document.createElement('img');
        artImage.className='legend-master-control-image';
        artImage.src=asset(layer.asset);artImage.alt='';artImage.draggable=false;
        artImage.setAttribute('aria-hidden','true');
        wrap.classList.add('legend-master-control');
        wrap.append(artImage);
      }
      const node=nodes[layer.id];
      if(node){
        wrap.classList.add('legend-binding','legend-'+layer.id);wrap.append(node);
        if(layer.id==='reels'){wrap.classList.add('live-grid');const ribbon=document.getElementById('bonusRibbon');if(ribbon)wrap.append(ribbon);}
        if(layer.id==='spinbutton'){const frame=node.querySelector('.spin-frame');if(frame)frame.src=asset(layer.asset);node.querySelector('.spin-rotor')?.remove();}
        if(['credits','betlabel','winamount'].includes(layer.id)){
          const caption=document.createElement('span');caption.className='legend-value-caption';caption.textContent=layer.id==='credits'?'KREDIT VIRTUAL':layer.id==='betlabel'?'TOTAL BET':'WIN';wrap.prepend(caption);
        }
        if(['buybtn','antebtn'].includes(layer.id)&&layer.asset)node.style.setProperty('--legend-panel',`url(${JSON.stringify(asset(layer.asset))})`);
      }else if(layer.asset){
        wrap.classList.add('legend-art');const image=document.createElement('img');image.src=asset(layer.asset);image.alt=layer.name||'';image.draggable=false;image.decoding='async';
        if(layer.crop){const c=layer.crop;Object.assign(image.style,{position:'absolute',left:-c.x/c.w*100+'%',top:-c.y/c.h*100+'%',width:100/c.w+'%',height:100/c.h+'%',objectFit:'fill'});wrap.style.overflow='hidden';}
        wrap.append(image);
      }else if(layer.kind==='text'){wrap.classList.add('legend-copy');wrap.textContent=layer.text||'';}
      scene.append(wrap);
    }
    game.append(scene);game.classList.add('has-published-scene','legend-raster');
    const promo=document.getElementById('promoBadge');if(promo)promo.hidden=true;
    window.SkygateRefitText=()=>window.SkygateTextFit?.request(scene);window.addEventListener('resize',window.SkygateRefitText);window.SkygateRefitText();
  };
  window.LegendBallSyncChrome=(project,asset)=>{
    for(const host of document.querySelectorAll('[data-game-brand]')){
      const img=host.querySelector('img');if(img){img.src=asset(project.layers.find(l=>l.id==='logo')?.asset||'legend-raster/logo.png');img.alt='LEGEND BALL X1000';}host.querySelector('.brand-number')?.remove();
    }
    document.documentElement.style.setProperty('--sg-action-image',`url(${JSON.stringify(asset('legend-raster/panel.png'))})`);
  };
})();

/* LEGEND BALL X1000 | V9 source-of-truth renderer.
 * Every layer uses one 1080x1920 coordinate plane, scaled uniformly.
 * Art/UI only. Settlement, spin, free spins, and wallet untouched.
 */
(() => {
  'use strict';
  const original=window.LegendBallApplyLayout;
  if(typeof original!=='function')throw Error('Expected core Legend renderer');
  const EXPECTED='legend-v9/scene-sky.webp';
  const unit=n=>(n/1080*100)+'cqw';
  const set=(element,name,value)=>element.style.setProperty(name,value,'important');
  const apply=project=>{
    if(project.layers.find(l=>l.id==='sky')?.asset!==EXPECTED)return;
    const scene=document.querySelector('.legend-scene');
    if(!scene)return;
    scene.dataset.uiVersion='curated-v9';
    const map=new Map(project.layers.map(l=>[l.id,l]));
    for(const [id,l] of map){
      const wrap=scene.querySelector('.published-layer[data-layer="'+id+'"]');
      if(!wrap)continue;
      set(wrap,'position','absolute');
      set(wrap,'display',l.visible===false?'none':'flex');
      set(wrap,'left',unit(l.x));
      set(wrap,'top',unit(l.y));
      set(wrap,'right','auto');
      set(wrap,'bottom','auto');
      set(wrap,'width',unit(l.w));
      set(wrap,'height',unit(id==='reels' ? l.w*5/6:l.h));
      set(wrap,'min-width','0');
      set(wrap,'min-height','0');
      set(wrap,'max-width','none');
      set(wrap,'max-height','none');
      set(wrap,'margin','0');
      set(wrap,'padding','0');
      set(wrap,'z-index',String(l.z));
      set(wrap,'opacity',String(l.opacity/100));
      set(wrap,'transform','rotate('+(l.rotate||0)+'deg)');
      set(wrap,'overflow',id==='reels'?'hidden':'visible');
      const image=wrap.querySelector(':scope > img');
      if(image){
        set(image,'width','100%');set(image,'height','100%');
        set(image,'object-fit',id==='sky'?'cover':'contain');
      }
    }
    // Legacy animations must not hide Studio-authored character layers.
    for(const id of ['guardian','dragon','logo']){
      const wrap=scene.querySelector('.published-layer[data-layer="'+id+'"]');
      if(!wrap)continue;
      set(wrap,'visibility','visible');
      set(wrap,'opacity',String((map.get(id)?.opacity??100)/100));
      set(wrap,'filter','none');
    }
    const board=scene.querySelector('[data-layer="reels"]');
    if(board)set(board,'aspect-ratio','6/5');
    scene.dataset.authoringWidth='1080';
    scene.dataset.authoringHeight='1920';
    window.dispatchEvent(new Event('legend-v9-ready'));
  };
  window.LegendBallApplyLayout=(project,asset)=>{
    original(project,asset);
    apply(project);
  };
  window.LegendV9={apply};
})();
/* One presentation contract for the game and Universal Game Studio. */
(() => {
 'use strict';
 const base=window.LegendBallApplyLayout, unit=n=>`${n/10.8}cqw`;
 const set=(el,key,value)=>el.style.setProperty(key,value,'important');
 const motionPreference=matchMedia('(prefers-reduced-motion: reduce)');
 const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches||document.hidden||!!document.getElementById('batterySetting')?.checked;
 let current,resolveAsset,scene,frame=0,tiltX=0,tiltY=0,targetX=0,targetY=0;
 let pageSuspended=false;
 const films=new Map();
 function movie(wrap,layer){
  if(!layer.motion||films.has(layer.id)||window.SkygateEditorPreview)return;
  const video=document.createElement('video');video.muted=true;video.defaultMuted=true;video.loop=true;video.playsInline=true;video.preload='none';video.src=resolveAsset(layer.motion.src);
  // Keep the inline decoder in the document so Safari can resume its media pipeline.
  video.className='legend-motion-source';video.setAttribute('aria-hidden','true');video.setAttribute('playsinline','');video.setAttribute('webkit-playsinline','');video.tabIndex=-1;
  const canvas=document.createElement('canvas');canvas.className='legend-motion';canvas.setAttribute('aria-hidden','true');
  const gl=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:false,preserveDrawingBuffer:false});
  if(!gl)return;
  let contextLost=false,callback=0,watchdog=0,generation=0,pending=false,needsGesture=false;
  let paintedFrames=0,restores=0,reloads=0,retries=0,lastMediaTime=-1,lastProgress=0;
  const allowed=()=>!pageSuspended&&!reduced()&&document.documentElement.dataset.boot==='entered';
  const shader=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error('Movie compositor unavailable');return s;};
  function initGraphics(){
   const program=gl.createProgram();
   const vertex=shader(gl.VERTEX_SHADER,'attribute vec2 p;varying vec2 uv;void main(){uv=vec2((p.x+1.0)*.5,(1.0-p.y)*.5);gl_Position=vec4(p,0.,1.);}');
   // Black matte only. The transparent poster remains the paused/error fallback.
   const fragment=shader(gl.FRAGMENT_SHADER,'precision mediump float;uniform sampler2D movie;varying vec2 uv;void main(){vec3 c=texture2D(movie,uv).rgb;float m=max(max(c.r,c.g),c.b);float a=smoothstep(.015,.07,m);gl_FragColor=vec4(c,a);}');
   gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.linkProgram(program);
   gl.deleteShader(vertex);gl.deleteShader(fragment);
   if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Movie compositor unavailable');
   gl.useProgram(program);
   gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
   const p=gl.getAttribLocation(program,'p');gl.enableVertexAttribArray(p);gl.vertexAttribPointer(p,2,gl.FLOAT,false,0,0);
   gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());gl.uniform1i(gl.getUniformLocation(program,'movie'),0);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
   // Restored contexts have fresh state even when the canvas dimensions did not change.
   gl.viewport(0,0,canvas.width,canvas.height);
  }
  const cancelFrame=()=>{if(!callback)return;if(video.cancelVideoFrameCallback)video.cancelVideoFrameCallback(callback);else cancelAnimationFrame(callback);callback=0;};
  const clearWatchdog=()=>{clearTimeout(watchdog);watchdog=0;};
  const stop=()=>{generation++;pending=false;clearWatchdog();cancelFrame();video.pause();canvas.classList.remove('ready');};
  const queueFrame=()=>{if(!callback&&allowed()&&!contextLost&&!video.paused)callback=video.requestVideoFrameCallback?video.requestVideoFrameCallback(paint):requestAnimationFrame(paint);};
  function paint(){
   callback=0;if(!allowed()||contextLost||gl.isContextLost()||video.paused)return;
   if(video.readyState>=2&&video.videoWidth&&video.videoHeight){
    if(canvas.width!==video.videoWidth||canvas.height!==video.videoHeight){canvas.width=video.videoWidth;canvas.height=video.videoHeight;gl.viewport(0,0,canvas.width,canvas.height);}
    try{
     gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,video);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
     if(!gl.isContextLost()){
      canvas.classList.add('ready');paintedFrames++;
      if(video.currentTime!==lastMediaTime){lastMediaTime=video.currentTime;lastProgress=performance.now();retries=0;}
     }
    }catch{canvas.classList.remove('ready');}
   }
   queueFrame();
  }
  function requestPlayback(){
   if(pending||!allowed()||contextLost)return;
   pending=true;const ticket=generation;
   video.play().then(()=>{
    // WebKit may fulfill an old play promise after pagehide. Never let that
    // late fulfillment restart a hidden/offscreen decoder.
    if(ticket!==generation){if(!allowed()||contextLost)video.pause();return;}
    pending=false;if(!allowed()||contextLost){video.pause();return;}
    needsGesture=false;queueFrame();
   }).catch(error=>{
    if(ticket!==generation)return;
    pending=false;
    if(error.name==='NotAllowedError'){needsGesture=true;clearWatchdog();}
   });
  }
  function watch(){
   watchdog=0;if(!allowed()||contextLost||needsGesture)return;
   // A resolved play() is not proof of animation: suspended decoders can stop
   // delivering frames after unlock. Retry, then reload only that video stream.
   if(performance.now()-lastProgress>2600){
    canvas.classList.remove('ready');cancelFrame();generation++;pending=false;
    video.pause();retries++;
    if(retries>3){needsGesture=true;clearWatchdog();return;}
    if(retries>1||video.error){video.load();reloads++;}
    lastProgress=performance.now();requestPlayback();
   }
   armWatchdog();
  }
  function armWatchdog(){if(!watchdog&&allowed()&&!contextLost&&!needsGesture)watchdog=setTimeout(watch,1000);}
  function start(){
   if(!allowed()||contextLost||gl.isContextLost())return;
   if(watchdog&&!video.paused&&callback&&!needsGesture)return;
   needsGesture=false;retries=0;lastProgress=performance.now();
   requestPlayback();queueFrame();armWatchdog();
  }
  canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();contextLost=true;stop();});
  canvas.addEventListener('webglcontextrestored',()=>{
   try{
    initGraphics();contextLost=false;restores++;lastMediaTime=-1;
    // Restoring GPU state must not revive playback while the page is locked.
    if(!allowed())stop();else start();
   }catch{canvas.classList.remove('ready');}
  });
  video.addEventListener('playing',()=>{
   if(!allowed()||contextLost){video.pause();canvas.classList.remove('ready');return;}
   queueFrame();
  });
  video.addEventListener('pause',()=>{cancelFrame();canvas.classList.remove('ready');armWatchdog();});
  video.addEventListener('error',()=>{canvas.classList.remove('ready');armWatchdog();});
  try{initGraphics();}catch{return;}
  wrap.append(video,canvas);
  films.set(layer.id,{video,canvas,start,stop,needsResume:()=>needsGesture||video.paused,getPaintedFrames:()=>paintedFrames,getRecovery:()=>({contextLost,restores,reloads,needsGesture})});
  document.getElementById('bootPlay')?.addEventListener('click',start,{once:true});
  start();
 }
 function apply(project,asset=resolveAsset){
  if(!project.layers.some(l=>l.asset==='legend-v10/background.webp'))return;
  current=project;resolveAsset=asset;scene=document.querySelector('.legend-scene');if(!scene)return;
  scene.dataset.uiVersion='unified-v10';
  scene.dataset.layoutVersion=project.layers.some(l=>l.id==='betpanel'&&l.asset==='legend-v12/bet-frame.webp')?'12':'10';
  const ids=new Set(project.layers.map(l=>l.id));
  for(const wrap of scene.querySelectorAll('.published-layer'))if(!ids.has(wrap.dataset.layer)){wrap.hidden=true;set(wrap,'display','none');}
  for(const l of project.layers){
   let wrap=scene.querySelector(`[data-layer="${l.id}"]`);
   if(!wrap){wrap=document.createElement('div');wrap.className='published-layer legend-art';wrap.dataset.layer=l.id;scene.append(wrap);if(l.asset){const img=document.createElement('img');img.alt=l.name;img.draggable=false;wrap.append(img);}else wrap.textContent=l.text||'';}
   wrap.hidden=false;
   for(const [k,v] of Object.entries({position:'absolute',display:l.visible===false?'none':'flex',left:unit(l.x),top:unit(l.y),right:'auto',bottom:'auto',width:unit(l.w),height:unit(l.id==='reels'?l.w*5/6:l.h),'min-width':'0','min-height':'0','max-width':'none','max-height':'none',margin:'0',padding:'0','z-index':String(l.z),opacity:String(l.opacity/100),transform:`rotate(${l.rotate||0}deg)`,overflow:l.id==='reels'?'hidden':'visible'}))set(wrap,k,v);
   wrap.dataset.parallaxX=l.parallax?.x||0;wrap.dataset.parallaxY=l.parallax?.y||0;
   const img=wrap.querySelector(':scope > img');
   if(img&&l.asset){if(img.getAttribute('src')!==asset(l.asset))img.src=asset(l.asset);const panel=scene.dataset.layoutVersion==='12'&&['creditpanel','betpanel'].includes(l.id);set(img,'width',panel?'var(--panel-w)':'100%');set(img,'height',panel?'var(--panel-h)':'100%');set(img,'object-fit',l.id==='sky'?'cover':scene.dataset.layoutVersion==='12'&&['winbanner','creditpanel','betpanel','lavaground'].includes(l.id)?'fill':'contain');}
   const control=wrap.querySelector('button');
   if(['minusbtn','plusbtn'].includes(l.id)&&!l.asset){wrap.classList.remove('legend-master-control');wrap.querySelector('.legend-master-control-image')?.remove();}
   if(control&&['buybtn','antebtn'].includes(l.id))control.style.setProperty('--legend-panel',`url(${JSON.stringify(asset(l.asset))})`);
   if(l.id==='reelframe'&&scene.dataset.layoutVersion==='12'){
    const grid=project.layers.find(x=>x.id==='reels');
    wrap.style.setProperty('--reel-border-image',`url(${JSON.stringify(asset(l.asset))})`);
    wrap.style.setProperty('--reel-border-width',[grid.y-l.y,l.x+l.w-grid.x-grid.w,l.y+l.h-grid.y-grid.w*5/6,grid.x-l.x].map(n=>unit(Math.max(0,n))).join(' '));
   }
   if(l.id==='spinbutton'){const spin=wrap.querySelector('.spin-frame');if(spin)spin.src=asset(l.asset);}
   if(wrap.classList.contains('legend-copy'))wrap.textContent=l.text||'';
   movie(wrap,l);
  }
  window.dispatchEvent(new Event('legend-v10-ready'));
 }
 window.LegendBallApplyLayout=(p,a)=>{base(p,a);apply(p,a);};
 function move(){
  if(!scene)return;
  if(reduced()||window.SkygateEditorPreview){targetX=0;targetY=0;}
  tiltX+=(targetX-tiltX)*.09;tiltY+=(targetY-tiltY)*.09;
  const scale=scene.clientWidth/1080;
  for(const el of scene.querySelectorAll('[data-parallax-x]')){el.style.translate=`${tiltX*Number(el.dataset.parallaxX)*scale}px ${tiltY*Number(el.dataset.parallaxY)*scale}px`;}
  frame=requestAnimationFrame(move);
 }
 window.addEventListener('legend-v10-ready',()=>{if(!frame)move();});
 window.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'){targetX=(e.clientX/innerWidth-.5)*2;targetY=(e.clientY/innerHeight-.5)*2;}});
 const orientation=e=>{if(e.gamma==null||e.beta==null)return;targetX=Math.max(-1,Math.min(1,e.gamma/20));targetY=Math.max(-1,Math.min(1,(e.beta-45)/20));};
 async function enableTilt(){try{if(typeof DeviceOrientationEvent==='undefined')return false;if(typeof DeviceOrientationEvent.requestPermission==='function'&&await DeviceOrientationEvent.requestPermission()!=='granted')return false;window.addEventListener('deviceorientation',orientation);return true;}catch{return false;}}
 document.getElementById('bootPlay')?.addEventListener('click',enableTilt,{once:true});
 const refreshMotion=()=>{for(const {start,stop} of films.values()){if(pageSuspended||reduced())stop();else start();}};
 const suspendMotion=()=>{pageSuspended=true;refreshMotion();};
 const resumeMotion=()=>{if(document.hidden)return;pageSuspended=false;refreshMotion();};
 document.addEventListener('visibilitychange',()=>document.hidden?suspendMotion():resumeMotion());
 window.addEventListener('pagehide',suspendMotion);
 window.addEventListener('pageshow',resumeMotion);
 window.addEventListener('focus',resumeMotion);
 document.addEventListener('freeze',suspendMotion);
 document.addEventListener('resume',resumeMotion);
 // If Safari requires a new gesture, recover on the next normal interaction.
 const gestureResume=()=>{if(!pageSuspended&&!reduced())for(const film of films.values())if(film.needsResume())film.start();};
 document.addEventListener('pointerdown',gestureResume,{passive:true});
 document.addEventListener('keydown',gestureResume);
 motionPreference.addEventListener('change',refreshMotion);
 document.getElementById('batterySetting')?.addEventListener('change',refreshMotion);
 window.LegendV10={apply,enableTilt,getProject:()=>structuredClone(current),getMotionState:()=>[...films].map(([id,{video,canvas,getPaintedFrames,getRecovery}])=>({id,...getRecovery(),paintedFrames:getPaintedFrames(),ready:canvas.classList.contains('ready'),connected:canvas.isConnected,readyState:video.readyState,networkState:video.networkState,src:video.currentSrc,time:video.currentTime,duration:video.duration,paused:video.paused,seeking:video.seeking,ended:video.ended,rate:video.playbackRate,bufferedEnd:video.buffered.length?video.buffered.end(video.buffered.length-1):0,loop:video.loop,error:video.error?.code||null,errorMessage:video.error?.message||null}))};
})();

/* Visual-only PNG catalog; uploaded assets remain authoritative. */
(() => {
 'use strict';
 const names=['crown','hourglass','ring','chalice','ruby','amethyst','topaz','emerald','sapphire','amber','pearl'];
 const balls=Object.freeze(['PYRA','NERIS','VOLTRA','TERRAK','SOLUNE','AETHER']);
 const resolve=(path,resolver)=>resolver?resolver(path):'/play/assets/'+path;
 const sprite=(kind,column=0,resolver)=>{
  const col=Number.isInteger(column)?Math.max(0,Math.min(5,column)):0;
  const file=kind==='scatter'?'scatter-'+(col+1):kind==='orb'?'multiplier':'symbol-'+({amber:'hourglass',pearl:'chalice'}[kind]||kind);
  const v10=window.LEGEND_DEFAULT_PROJECT?.layers.some(l=>l.asset==='legend-v10/background.webp');
  return resolve(v10?'legend-v10/symbol-'+(kind==='scatter'?'scatter':kind==='orb'?'multiplier':({amber:'chalice',pearl:'hourglass'}[kind]||kind))+'.webp':'legend-master/'+file+'.png',resolver);
 };
 window.LegendBallArt=Object.freeze({version:5,format:'png',balls,sprite,logo:'/play/assets/legend-raster/logo.png',hero:'/play/assets/legend-raster/hero.png',textures:resolver=>[...names.map(n=>sprite(n,0,resolver)),sprite('orb',0,resolver),...balls.map((_,i)=>sprite('scatter',i,resolver))]});
})();

}
