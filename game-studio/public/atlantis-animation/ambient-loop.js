/* Alpha 22: recover a paused native ambient loop, without overriding motion policy. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.AtlantisAmbientLoop=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  function attach(video,{allowed,onFailure=()=>{},schedule=(fn,ms)=>setTimeout(fn,ms),clear=id=>clearTimeout(id)}={}){
    let timer=null,attempts=0,disposed=false,last=-1;
    const cancel=()=>{if(timer!==null){clear(timer);timer=null;}};
    const recover=()=>{
      if(disposed||!video.loop||!allowed()||!video.paused||video.error||timer!==null||attempts>=2)return;
      const t=video.currentTime,d=video.duration;
      if(!video.ended&&t>.4&&(!Number.isFinite(d)||d-t>.4))return;
      timer=schedule(async()=>{
        timer=null;
        if(disposed||!allowed()||!video.paused||video.error)return;
        attempts++;
        try{if(video.ended)video.currentTime=0;await video.play();}
        catch{if(!disposed&&allowed())onFailure();}
      },150);
    };
    const progress=()=>{const t=video.currentTime;if(t>last+.2){attempts=0;last=t;}else if(t<last-.5)last=t;};
    for(const name of ['pause','ended','seeked'])video.addEventListener(name,recover);
    video.addEventListener('timeupdate',progress);
    return {cancel,dispose(){disposed=true;cancel();for(const name of ['pause','ended','seeked'])video.removeEventListener(name,recover);video.removeEventListener('timeupdate',progress);}};
  }
  return Object.freeze({attach});
});
