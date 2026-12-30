/* XDPLAY presentation schema. No gameplay configuration is accepted here. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.XDAnimationModel=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const SCHEMA='xdplay.animation-project/v1';
  const EVENTS=Object.freeze(['scene.ready','spin.start','reels.landed','symbols.highlight','symbols.removal','cascade.landed','multiplier.applied','bonus.triggered','round.celebration','round.complete','scene.resume']);
  const STATES=Object.freeze(['idle','appearance','landing','highlight','winning','shatter','dissolve','energy-release','removal','reappearance']);
  const SYMBOLS=Object.freeze({crown:'Atlantean Warrior Helmet',hourglass:'Ocean Astrolabe',ring:'Nautilus Relic',chalice:'Atlantis Treasure Chest',ruby:'Red Coral',amethyst:'Bioluminescent Jellyfish',topaz:'Golden Seahorse',emerald:'Ocean Amphora',sapphire:'Sapphire Manta Ray',scatter:'Sacred Trident',orb:'Ocean Energy Core'});
  const QUALITIES=Object.freeze({ULTRA:{fps:60,instances:16,memory:64*1024*1024,tier:'HIGH'},HIGH:{fps:60,instances:10,memory:40*1024*1024,tier:'HIGH'},BALANCED:{fps:30,instances:6,memory:20*1024*1024,tier:'BALANCED'},BATTERY_SAVER:{fps:0,instances:0,memory:0,tier:'BALANCED'}});
  const clone=x=>JSON.parse(JSON.stringify(x));
  const fail=m=>{throw Error(m)};
  const number=(v,min,max,key)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)fail('Invalid '+key);return v;};
  const integer=(v,min,max,key)=>{number(v,min,max,key);if(!Number.isInteger(v))fail('Invalid '+key);return v;};
  const id=v=>{if(typeof v!=='string'||!/^[-a-zA-Z0-9_]{1,80}$/.test(v))fail('Invalid ID');return v;};
  const enums=(v,allowed,key)=>{if(!allowed.includes(v))fail('Invalid '+key);return v;};
  const point=v=>{if(!Array.isArray(v)||v.length!==2)fail('Invalid pivot/anchor');return v.map(n=>number(n,0,1,'point'));};
  const path=v=>{if(typeof v!=='string'||v.length>200||!/^[-a-zA-Z0-9_./]+\.(webp|png)$/.test(v)||v.includes('..')||v.startsWith('/'))fail('Raster relative asset required');return v;};
  function validateManifest(input){
    if(input?.schema!=='xdplay.animation-manifest/v1'||typeof input.gameId!=='string'||!Array.isArray(input.assets)||input.assets.length>100)fail('Unsupported animation manifest');
    id(input.gameId);const seen=new Set();
    for(const a of input.assets){
      id(a.id);if(seen.has(a.id))fail('Duplicate asset');seen.add(a.id);
      integer(a.version,1,10000,'asset version');integer(a.frameCount,1,180,'frame count');number(a.fps,1,60,'fps');
      number(a.durationMs,1,30000,'duration');if(Math.abs(a.durationMs-a.frameCount/a.fps*1000)>2)fail('Inconsistent frame duration');
      point(a.pivot);point(a.anchor);path(a.fallbackAsset);enums(a.blendMode,['normal','screen','plus-lighter'],'blend mode');
      enums(a.qualityStatus,['approved','candidate','rejected'],'quality status');
      enums(a.playbackMode,['once','loop','pingpong'],'playback');
      if(typeof a.loop!=='boolean'||!Array.isArray(a.variants)||!a.variants.length||a.variants.length>4)fail('Invalid variants');
      if(!/^[a-f0-9]{64}$/.test(a.sourceChecksum))fail('Missing source checksum');
      const tiers=new Set();
      for(const v of a.variants){
        enums(v.qualityTier,['ULTRA','HIGH','BALANCED'],'quality tier');if(tiers.has(v.qualityTier))fail('Duplicate tier');tiers.add(v.qualityTier);
        integer(v.frameWidth,1,2048,'frame width');integer(v.frameHeight,1,2048,'frame height');
        if(!Array.isArray(v.pages)||!v.pages.length||v.pages.length>16||v.frames?.length!==a.frameCount)fail('Incomplete atlas');
        for(const p of v.pages){path(p.file);integer(p.width,1,2048,'atlas width');integer(p.height,1,2048,'atlas height');integer(p.bytes,1,16*1024*1024,'file size');if(!/^[a-f0-9]{64}$/.test(p.sha256))fail('Atlas checksum missing');}
        const memory=v.pages.reduce((n,p)=>n+p.width*p.height*4,0);if(v.memoryEstimateBytes!==memory)fail('Incorrect memory estimate');
        if(v.fileSizeBytes!==v.pages.reduce((n,p)=>n+p.bytes,0))fail('Incorrect file size');
        for(const f of v.frames){integer(f.page,0,v.pages.length-1,'page');integer(f.x,0,2048,'frame x');integer(f.y,0,2048,'frame y');if(f.w!==v.frameWidth||f.h!==v.frameHeight||f.x+f.w>v.pages[f.page].width||f.y+f.h>v.pages[f.page].height)fail('Frame exceeds atlas');}
      }
    }
    return clone(input);
  }
  const PROPS={opacity:[0,1],x:[-2000,2000],y:[-2000,2000],scale:[.05,4],rotation:[-360,360],visible:[0,1]};
  function validateProject(p,manifest){
    if(p?.schema!==SCHEMA||p.gameId!==manifest.gameId)fail('Incompatible animation project');
    const approved=new Set(manifest.assets.filter(a=>a.qualityStatus==='approved').map(a=>a.id));
    const version=integer(p.version,1,100000,'project version');
    const knownUpgrade=p.gameId==='empire-of-atlantis'&&p.assetVersion==='alpha05c.1'&&manifest.version==='alpha22.1';
    if(p.assetVersion!==manifest.version&&!knownUpgrade)fail('Asset manifest version mismatch');
    if(!Array.isArray(p.tracks)||p.tracks.length>32||!Array.isArray(p.bindings)||p.bindings.length>64)fail('Project exceeds budget');
    const durationMs=integer(p.durationMs,100,30000,'timeline duration');
    const range=p.loopRange||[0,durationMs];if(!Array.isArray(range)||range.length!==2)fail('Invalid loop range');
    number(range[0],0,durationMs-1,'loop start');number(range[1],range[0]+1,durationMs,'loop end');
    const seen=new Set();
    const tracks=p.tracks.map(t=>{
      id(t.id);if(seen.has(t.id))fail('Duplicate track');seen.add(t.id);
      const assetId=id(t.assetId);if(!approved.has(assetId))fail('Animation asset is not approved');
      const target=enums(t.target,['symbols','orb','scatter','guardian','scene'],'visual target');
      const startMs=integer(t.startMs,0,durationMs,'start');const length=integer(t.durationMs,1,30000,'clip duration');if(startMs+length>durationMs)fail('Clip exceeds timeline');
      if(!Array.isArray(t.keyframes)||t.keyframes.length>128)fail('Invalid keyframes');
      let last=-1;
      const keyframes=t.keyframes.map(k=>{number(k.time,0,length,'keyframe time');if(k.time<=last)fail('Keyframes must increase');last=k.time;const out={time:k.time,easing:enums(k.easing||'linear',['linear','ease-in','ease-out','ease-in-out','step'],'easing')};for(const [key,[min,max]]of Object.entries(PROPS))if(k[key]!==undefined)out[key]=number(k[key],min,max,key);return out;});
      return {id:t.id,name:String(t.name||t.id).slice(0,80),assetId,target,startMs,durationMs:length,speed:number(t.speed??1,.1,4,'speed'),opacity:number(t.opacity??1,0,1,'opacity'),z:integer(t.z??1,0,100,'layer order'),pivot:point(t.pivot||[.5,.5]),blendMode:enums(t.blendMode||'screen',['normal','screen','plus-lighter'],'blend'),visible:t.visible!==false,keyframes};
    });
    const bids=new Set();const bindings=p.bindings.map(b=>{
      id(b.id);if(bids.has(b.id))fail('Duplicate binding');bids.add(b.id);if(!seen.has(b.trackId))fail('Unknown track');
      if(b.fallbackAsset!==undefined)path(b.fallbackAsset);
      return {id:b.id,event:enums(b.event,EVENTS,'event'),trackId:b.trackId,delayMs:integer(b.delayMs??0,0,5000,'delay'),durationMs:integer(b.durationMs??1000,1,10000,'duration'),intensity:number(b.intensity??1,0,2,'intensity'),priority:integer(b.priority??1,0,10,'priority'),interruption:enums(b.interruption||'replace',['replace','ignore','finish'],'interruption'),loop:!!b.loop,fallbackAsset:b.fallbackAsset||'assets/symbols/orb.png',mobileQuality:enums(b.mobileQuality||'inherit',['inherit','BALANCED','BATTERY_SAVER'],'mobile quality')};
    });
    return {schema:SCHEMA,gameId:p.gameId,version,assetVersion:manifest.version,durationMs,loopRange:[...range],tracks,bindings};
  }
  function frameAt(asset,elapsed,speed=1,loop=asset.loop){
    let n=Math.floor(Math.max(0,elapsed)*asset.fps*speed/1000);
    if(asset.playbackMode==='pingpong'){const span=Math.max(1,asset.frameCount*2-2);n%=span;return n<asset.frameCount?n:span-n;}
    return loop?n%asset.frameCount:Math.min(asset.frameCount-1,n);
  }
  function ease(t,mode){return mode==='step'?0:mode==='ease-in'?t*t:mode==='ease-out'?1-(1-t)*(1-t):mode==='ease-in-out'?(t<.5?2*t*t:1-(-2*t+2)**2/2):t;}
  function sample(track,time){
    const out={opacity:track.opacity,x:0,y:0,scale:1,rotation:0,visible:track.visible?1:0};
    for(const prop of Object.keys(PROPS)){
      const keys=track.keyframes.filter(k=>k[prop]!==undefined);if(!keys.length)continue;
      const before=[...keys].reverse().find(k=>k.time<=time)||keys[0];const after=keys.find(k=>k.time>time)||before;
      const t=before===after?0:ease(Math.max(0,Math.min(1,(time-before.time)/(after.time-before.time))),before.easing);
      out[prop]=before[prop]+(after[prop]-before[prop])*t;
    }
    return out;
  }
  function selectVariant(asset,quality){const tier=(QUALITIES[quality]||QUALITIES.HIGH).tier;return asset.variants.find(v=>v.qualityTier===tier)||asset.variants.at(-1);}
  return Object.freeze({SCHEMA,EVENTS,STATES,SYMBOLS,QUALITIES,validateManifest,validateProject,frameAt,sample,selectVariant});
});

