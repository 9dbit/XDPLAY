/* Presentation-only adapter: it receives immutable visual facts, never math state. */
(function(root,factory){const api=factory(root);if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.AtlantisAnimation=api;})(typeof globalThis!=='undefined'?globalThis:this,function(root){
  'use strict';
  const M=typeof module==='object'&&module.exports?require('./animation-model.js'):root.XDAnimationModel;
  const C=typeof module==='object'&&module.exports?require('./cinematic-player.js'):root.XDCinematic;
  const transitions=Object.freeze({'scene.ready':'appearance','spin.start':'removal','reels.landed':'landing','symbols.highlight':'winning','symbols.removal':'shatter','cascade.landed':'reappearance','multiplier.applied':'energy-release','bonus.triggered':'highlight','round.complete':'idle','scene.resume':'idle'});
  function positions(event,detail,cells,target){
    const requested=Array.isArray(detail.positions)?new Set(detail.positions.filter(Number.isInteger)):null;
    return cells.map((cell,i)=>({cell,i})).filter(({cell,i})=>(!requested||requested.has(i))&&(target==='symbols'||cell.kind===target));
  }
  class Controller {
    constructor({manifest,project,cells,guardian,scene,base='animations/',quality='HIGH',mobile=false,player,document=root.document}={}){
      this.project=M.validateProject(project,manifest);this.cells=cells;this.guardian=guardian;this.scene=scene;this.document=document;this.player=player||new C.Player({manifest,base,quality});this.quality=quality;this.mobile=mobile;this.battery=false;this.reduced=false;this.hidden=false;this.events={};this.disposed=false;
    }
    policy({quality=this.quality,battery=this.battery,reduced=this.reduced,hidden=this.hidden}={}){
      this.quality=quality;this.battery=battery;this.reduced=reduced;this.hidden=hidden;
      this.player.setPolicy({quality:battery?'BATTERY_SAVER':quality,reduced,hidden});
      if(battery||reduced||hidden)for(const c of this.cells)c.tile.removeAttribute('data-animation-state');
    }
    emit(event,detail={}){
      if(this.disposed||!M.EVENTS.includes(event))return false;
      this.events[event]=(this.events[event]||0)+1;
      if(event==='spin.start'){this.player.stopAll();for(const c of this.cells)c.tile.removeAttribute('data-animation-state');}
      if(this.hidden||this.reduced||this.battery||this.quality==='BATTERY_SAVER')return true;
      const state=transitions[event];if(state)for(const {cell}of positions(event,detail,this.cells,'symbols'))cell.tile.dataset.animationState=state;
      if(this.guardian)this.guardian.dataset.characterState=event==='bonus.triggered'?'trident-charging':event==='round.celebration'?'celebration-reaction':event==='spin.start'?'event-reaction':event==='round.complete'?'return-to-idle':'calm-idle';
      for(const binding of this.project.bindings.filter(b=>b.event===event)){
        const track=this.project.tracks.find(t=>t.id===binding.trackId);if(!track?.visible)continue;
        const targets=track.target==='guardian'?[{host:this.guardian,key:'guardian'}]:track.target==='scene'?[{host:this.scene,key:'scene'}]:positions(event,detail,this.cells,track.target).map(({cell,i})=>({host:cell.tile,key:'cell-'+i}));
        for(const {host,key}of targets){
          if(!host)continue;
          const q=!this.mobile||binding.mobileQuality==='inherit'?undefined:binding.mobileQuality;
          if(q==='BATTERY_SAVER')continue;
          void this.player.play(key+'-'+track.id,host,track.assetId,{...track,track,delayMs:binding.delayMs+track.startMs,durationMs:binding.durationMs,intensity:binding.intensity,priority:binding.priority,interruption:binding.interruption,loop:binding.loop,quality:q});
        }
      }
      return true;
    }
    stats(){return {...this.player.stats(),reduced:this.reduced,hidden:this.hidden,events:{...this.events},assetVersion:this.project.assetVersion};}
    destroy(){this.disposed=true;this.player.destroy();for(const c of this.cells)c.tile.removeAttribute('data-animation-state');}
  }
  function mount({cells,guardian,scene,project,base='animations/'}={}){
    let controller=null,alive=true,entered=false,pageSuspended=false,bootObserver=null,battery=false,selected='HIGH',quality='HIGH',error=null,last=0,frames=[],raf=0,adaptive=false;
    try{selected=localStorage.getItem('atlantis-quality-v1')||'HIGH';}catch{}if(!M.QUALITIES[selected])selected='HIGH';quality=selected;
    const media=matchMedia('(prefers-reduced-motion: reduce)');
    const sync=(resume=true)=>{if(!alive)return;const wasBlocked=controller&&(controller.hidden||controller.reduced||controller.battery||controller.quality!==quality);controller?.policy({quality,battery,reduced:media.matches,hidden:document.hidden||pageSuspended||!entered});document.documentElement.dataset.animationQuality=battery?'BATTERY_SAVER':quality;if(resume&&wasBlocked&&entered&&!pageSuspended&&!document.hidden&&!media.matches&&!battery&&quality!=='BATTERY_SAVER')controller?.emit('scene.resume');};
    const ready=Promise.all([fetch(base+'manifest.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('Manifest unavailable');return r.json();}),project?Promise.resolve(project):fetch(base+'project.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('Animation project unavailable');return r.json();})]).then(([manifest,p])=>{
      if(!alive)return;controller=new Controller({manifest,project:p,cells,guardian,scene,base,quality,mobile:matchMedia('(pointer: coarse)').matches||innerWidth<=600});const enter=()=>{if(entered||document.documentElement.dataset.boot!=='entered')return;entered=true;bootObserver?.disconnect();sync(false);controller.emit('scene.ready');};bootObserver=new MutationObserver(enter);bootObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-boot']});sync();enter();
    }).catch(e=>{error=e.message;});
    const monitor=time=>{
      if(!alive)return;
      // Reconcile when a browser defers MediaQueryList change delivery (including capture).
      if(controller&&controller.reduced!==media.matches)sync();
      if(!document.hidden&&!pageSuspended&&!media.matches&&!battery){if(last){const delta=time-last;if(delta<500){frames.push(delta);if(frames.length>240)frames.shift();}if(frames.length===240&&frames.filter(n=>n>35).length>60&&quality!=='BALANCED'&&quality!=='BATTERY_SAVER'){quality='BALANCED';adaptive=true;sync();}}last=time;}else last=0;
      raf=requestAnimationFrame(monitor);
    };
    const visibility=()=>{last=0;sync();};
    document.addEventListener('visibilitychange',visibility);media.addEventListener('change',sync);raf=requestAnimationFrame(monitor);sync();
    const select=document.getElementById('animationQuality');const chooseQuality=()=>{selected=select.value;quality=selected;adaptive=false;frames=[];last=0;try{localStorage.setItem('atlantis-quality-v1',selected);}catch{}sync();};if(select){select.value=selected;select.addEventListener('change',chooseQuality);}
    const pagehide=()=>{pageSuspended=true;last=0;sync();},pageshow=()=>{pageSuspended=false;visibility();};window.addEventListener('pagehide',pagehide);window.addEventListener('pageshow',pageshow);
    const api={ready,emit:(e,d)=>controller?.emit(e,d),policy:p=>{battery=!!p.battery;sync();},stats:()=>({...(controller?.stats()||{active:0,pending:0}),selected,adaptive,error,samples:frames.length,averageFrameMs:frames.length?frames.reduce((a,b)=>a+b,0)/frames.length:null,p95FrameMs:frames.length?[...frames].sort((a,b)=>a-b)[Math.floor(frames.length*.95)]:null}),destroy:()=>{alive=false;bootObserver?.disconnect();cancelAnimationFrame(raf);controller?.destroy();document.removeEventListener('visibilitychange',visibility);media.removeEventListener('change',sync);select?.removeEventListener('change',chooseQuality);window.removeEventListener('pagehide',pagehide);window.removeEventListener('pageshow',pageshow);}};
    return api;
  }
  return Object.freeze({Controller,mount,positions,transitions});
});
