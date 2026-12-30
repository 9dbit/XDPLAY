const vectors={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
export function nudgeDesign(design,selection,layout,key,step=1){
 const v=vectors[key];if(!v||!selection)return design;
 const node=design.nodes.find(n=>'node:'+n.id===selection),layouts=node?.layouts||design.elements[selection]||{};
 const base={...layouts.all,...(layout==='all'?{}:layouts[layout])},x=node?'x':'translateX',y=node?'y':'translateY';
 const clamp=n=>Math.max(-4000,Math.min(4000,n));
 const values={};if(v[0])values[x]=clamp((base[x]||0)+v[0]*step);if(v[1])values[y]=clamp((base[y]||0)+v[1]*step);
 if(Object.entries(values).every(([k,v])=>v===(base[k]||0)))return design;
 const next=structuredClone(design),target=node?next.nodes.find(n=>n.id===node.id).layouts:(next.elements[selection]??={});
 target[layout]={...target[layout],...values};return next;
}
export function createNudgeController({enabled,move,now=()=>performance.now(),schedule=setInterval,cancel=clearInterval}){
 let hold=null,timer=null;
 function stop(){if(timer!==null)cancel(timer);timer=null;hold=null;}
 function down(e,preview=false){
  if(!vectors[e.key]||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||!enabled()){stop();return false;}
  if(!preview&&(e.target?.isContentEditable||e.target?.closest?.('input,textarea,select,[role="slider"],[role="separator"],[role="dialog"],[role="menu"]'))){stop();return false;}
  e.preventDefault();
  if(hold?.key===e.key){hold.shift=e.shiftKey;return true;}
  stop();hold={key:e.key,start:now(),shift:e.shiftKey};move(e.key,e.shiftKey?10:1,true);
  timer=schedule(()=>{if(!hold||!enabled()){stop();return;}const elapsed=now()-hold.start;if(elapsed<350)return;move(hold.key,hold.shift?10:elapsed>=1600?10:elapsed>=800?5:2,false);},40);
  return true;
 }
 function up(e){if(hold?.key===e.key)stop();}
 return {down,up,stop};
}
