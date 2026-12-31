import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {mountProductionPreview} from '../src/production-preview/index.js';
const require=createRequire(import.meta.url);
const {JSDOM}=require('jsdom');
const previews=JSON.parse(readFileSync(new URL('../src/native-previews.json',import.meta.url)));
const metadata=JSON.parse(readFileSync(new URL('../src/production-preview/manifest.json',import.meta.url)));
function fixture(game){
 const dom=new JSDOM(previews[game],{url:metadata[game].origin});
 const w=dom.window,doc=w.document;
 doc.querySelectorAll('script,audio,video,source').forEach(el=>el.remove());
 w.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});
 w.ResizeObserver=class{observe(){}disconnect(){}};
 w.requestAnimationFrame=()=>1;w.cancelAnimationFrame=()=>{};
 w.HTMLImageElement.prototype.decode=()=>Promise.resolve();
 Object.defineProperty(doc.documentElement,'clientWidth',{value:393});
 Object.defineProperty(w,'innerWidth',{value:393});Object.defineProperty(w,'innerHeight',{value:852});
 w.fetch=()=>{throw Error('Preview must not make API calls');};
 return {dom,w,doc};
}
for(const game of Object.keys(previews))test(game+' mounts production visual structure without game bootstrap',()=>{
 const {dom,doc}=fixture(game);
 try{
  mountProductionPreview(doc,game);
  assert.equal(doc.documentElement.dataset.studioHydrated,game);
  assert.equal(doc.querySelectorAll('script').length,0);
  if(game==='uno-luck'){
   assert.equal(doc.querySelectorAll('#orbit-ring .led-slot').length,9);
   assert.equal(doc.querySelectorAll('.result-slot .card3d').length||doc.querySelectorAll('[id^="result-"] .card3d').length,3);
  }else if(game==='mahjong-wild'){
   assert.equal(doc.querySelectorAll('#board .reel').length,5);
   assert.equal(doc.querySelectorAll('#board .tile').length,23);
   assert.equal(doc.getElementById('game-stage').dataset.fullframe,'portrait');
  }else{
   assert.ok(doc.querySelectorAll('.published-layer').length>=22);
   assert.equal(doc.querySelectorAll('#reels .reel-column').length,6);
   assert.equal(doc.querySelectorAll('#reels .tile').length,game==='empire-of-atlantis'?120:60);
   assert.equal(doc.querySelectorAll('#reels .tile:not([aria-hidden])').length,30);
   assert.ok(doc.querySelector('[data-layer="spinbutton"] #spin'));
   if(game==='skygate-5000'){
    assert.ok(doc.querySelector('.game.olympus-gold'));
    assert.match(doc.querySelector('[data-layer="sky"] img').src,/assets\/restored\//);
   }
   if(game==='empire-of-atlantis'){
    assert.equal(doc.querySelectorAll('.split-wallet-panel').length,2);
    assert.equal(doc.querySelectorAll('.speed-options button').length,3);
   }
   if(game==='legend-ball-x1000')assert.equal(doc.querySelector('.legend-scene').dataset.layoutVersion,'12');
  }
  const count=doc.querySelectorAll('*').length;mountProductionPreview(doc,game);assert.equal(doc.querySelectorAll('*').length,count);
 }finally{dom.window.close();}
});
test('Atlantis presentation delta is applied to native wrapper without mutating baseline',()=>{
 const a=fixture('empire-of-atlantis'),b=fixture('empire-of-atlantis');
 try{mountProductionPreview(a.doc,'empire-of-atlantis',{layers:{logo:{x:200,opacity:50}}});mountProductionPreview(b.doc,'empire-of-atlantis');
  assert.equal(a.doc.querySelector('[data-layer="logo"]').style.opacity,'0.5');
  assert.notEqual(a.doc.querySelector('[data-layer="logo"]').style.left,b.doc.querySelector('[data-layer="logo"]').style.left);
  assert.equal(b.doc.querySelector('[data-layer="logo"]').style.opacity,'1');
 }finally{a.dom.window.close();b.dom.window.close();}
});
