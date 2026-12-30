import test from 'node:test';import assert from 'node:assert/strict';
import {nudgeDesign,createNudgeController} from '../src/asset-nudge.mjs';
test('pixel movement inherits layout, keeps the other axis and clamps bounds',()=>{
 const d={nodes:[{id:'n_fixture',layouts:{all:{x:24,y:120},mobile:{y:150}}}],elements:{logo:{all:{translateX:12,translateY:3}}}};
 assert.equal(nudgeDesign(d,'node:n_fixture','mobile','ArrowRight').nodes[0].layouts.mobile.x,25);
 assert.equal(nudgeDesign(d,'node:n_fixture','mobile','ArrowUp').nodes[0].layouts.mobile.y,149);
 const p=nudgeDesign(d,'logo','desktop','ArrowLeft',10);assert.equal(p.elements.logo.desktop.translateX,2);assert.equal(p.elements.logo.all.translateY,3);assert.equal(d.nodes[0].layouts.all.x,24);
 const near=nudgeDesign(d,'logo','all','ArrowRight',5000);assert.equal(near.elements.logo.all.translateX,4000);assert.equal(nudgeDesign(near,'logo','all','ArrowRight'),near);
});
test('tap is one pixel, holds accelerate, repeat does not multiply timers and release stops',()=>{
 let time=0,tick,scheduled=0,cancelled=0;const calls=[];
 const c=createNudgeController({enabled:()=>true,move:(...args)=>calls.push(args),now:()=>time,schedule:fn=>{tick=fn;scheduled++;return 1;},cancel:()=>{cancelled++;}});
 const event=(key,shiftKey=false)=>({key,shiftKey,preventDefault(){}});
 c.down(event('ArrowRight'));assert.deepEqual(calls, [['ArrowRight',1,true]]);c.down(event('ArrowRight'));assert.equal(scheduled,1);
 time=320;tick();assert.equal(calls.length,1);time=400;tick();assert.equal(calls.at(-1)[1],2);time=900;tick();assert.equal(calls.at(-1)[1],5);time=1700;tick();assert.equal(calls.at(-1)[1],10);
 c.up(event('ArrowRight'));const count=calls.length;tick();assert.equal(calls.length,count);assert.equal(cancelled,1);
 c.down(event('ArrowDown',true));assert.deepEqual(calls.at(-1),['ArrowDown',10,true]);c.stop();
});
test('text inputs and modifier shortcuts do not move the selection; preview arrows do',()=>{
 let moved=0;const c=createNudgeController({enabled:()=>true,move:()=>moved++,schedule:()=>1,cancel(){}});
 const e={key:'ArrowRight',target:{closest:()=>true},preventDefault(){}};assert.equal(c.down(e),false);assert.equal(moved,0);assert.equal(c.down({...e,ctrlKey:true},true),false);assert.equal(c.down(e,true),true);assert.equal(moved,1);c.stop();
});
