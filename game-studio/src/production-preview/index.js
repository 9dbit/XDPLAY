import baselines from './baselines.json' with {type:'json'};
import atlantisLayout from './atlantis-layout.js';
import atlantisRefinement from './atlantis-refinement.js';
import skygateLayout from './skygate-layout.js';
import legendLayout from './legend-layout.js';
import atlantisReels from './empire-of-atlantis-reels.js';
import skygateReels from './skygate-5000-reels.js';
import legendReels from './legend-ball-x1000-reels.js';
import mahjongLayout from './mahjong-layout.js';
import {mountBoard} from './mahjong-board.js';
import unoWheel from './uno-wheel.js';
import {createCards} from './uno-cards.js';

const idle=['emerald','amber','ruby','scatter','sapphire','topaz','amethyst','pearl','sapphire','emerald','pearl','ruby','scatter','topaz','orb','amethyst','amber','emerald','sapphire','ruby','pearl','amber','topaz','scatter','emerald','amethyst','topaz','amber','sapphire','pearl'];
const transparent='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';

/** Hydrate native presentation only. The iframe has no script/connect permission.
 * No game bootstrap, authentication, API, RNG or wallet clients are installed.
 * The caller owns the document, which is discarded on revision changes.
 */
export function mountProductionPreview(doc,game,presentation={}){
 const w=doc.defaultView;
 if(doc.documentElement.dataset.studioHydrated)return;
 if(game==='uno-luck'){
  unoWheel(doc,w);const card=createCards(doc),wheel=new w.UNOLuckLEDWheel(doc.getElementById('orbit-ring'),card,9);
  wheel.idleEnabled=false;
  wheel.mount(['1','SKIP','3','WILD','5','REVERSE','7','+2','9'].map((face,i)=>({color:face==='WILD'?'wild':['red','blue','yellow','green'][i%4],face})));
  for(let i=0;i<3;i++)doc.getElementById('result-'+i)?.replaceChildren(card({color:'blue',face:'?'},false,true));
 }else if(game==='mahjong-wild'){
  mountBoard(doc,w);mahjongLayout(doc,w);
 }else{
  const baseline=baselines[game];if(!baseline)throw Error('Production preview unavailable: '+game);
  const p=structuredClone(baseline.project);
  for(const layer of p.layers){const patch=presentation.layers?.[layer.id];if(patch){Object.assign(layer,patch);if(patch.image)layer.asset=patch.image;}}
  const asset=path=>{
   if(/^(https:|data:)/.test(path))return path;
   const override=baseline.overrides['asset:'+path];
   if(override)return new URL((game==='skygate-5000'?'assets/restored/':'/play/media/')+override.file,doc.baseURI).href;
   if(game==='empire-of-atlantis'&&path.startsWith('ui/')&&path.endsWith('.svg'))path=path.slice(0,-4)+'.webp';
   return new URL('assets/'+path,doc.baseURI).href;
  };
  w.SkygateEditorPreview=true;
  w.SkygateTextFit={request:()=>{}};
  w.SkygateCascadeArt={edge:transparent,burst:transparent,firework:transparent};
  if(game==='empire-of-atlantis'){
   atlantisRefinement(doc,w);atlantisLayout(doc,w);atlantisReels(doc,w);w.SkygateApplyLayout(p,asset);
  }else if(game==='skygate-5000'){
   skygateLayout(doc,w);skygateReels(doc,w);w.SkygateApplyLayout(p,asset);
  }else{
   w.LEGEND_DEFAULT_PROJECT=p;legendLayout(doc,w);legendReels(doc,w);w.LegendBallApplyLayout(p,asset);
  }
  const art={ruby:'ruby',sapphire:'sapphire',emerald:'emerald',amethyst:'amethyst',topaz:'topaz',amber:'ring',pearl:'chalice',scatter:'crown',orb:'orb',ring:'ring',crown:'crown',hourglass:'hourglass',chalice:'chalice'};
  const reels=new w.SkygateReels(doc.getElementById('reels'),{asset,art,label:{},legacyOrb:false,motion:p.spinMotion});
  reels.render((p.grid||idle).map((kind,i)=>({id:i+1,kind,...(kind==='orb'?{multiplier:2}:{})})));
  for(const [id,text] of Object.entries({credits:'100,000.00',betText:'2.00',win:'0.00',autoStatus:'AUTO',turboStatus:'NORMAL'})){const el=doc.getElementById(id);if(el)el.textContent=text;}
  doc.querySelector('[data-spin-speed="normal"]')?.setAttribute('aria-pressed','true');
 }
 // Hydrated image paths must stay on the game origin, including root-relative
 // Mahjong/UNO assets. baseURI handles this without any network proxy.
 for(const el of doc.querySelectorAll('img'))if(el.getAttribute('src'))el.src=new URL(el.getAttribute('src'),doc.baseURI).href;
 doc.documentElement.dataset.studioHydrated=game;
}
