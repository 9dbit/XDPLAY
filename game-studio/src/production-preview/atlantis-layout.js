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
window.SkygateApplyLayout=(project,asset)=>{
  const game=document.querySelector('.game');
  const legacyCircle={autobtn:'auto',turbobtn:'turbo',menubtn:'menu',soundbtn:'sound',infobtn:'info',minusbtn:'minus',plusbtn:'plus'};
  project={...project,layers:project.layers.map(l=>l.asset?.startsWith('ui/')&&l.asset.endsWith('.svg')?{...l,asset:l.asset.includes('spin_button_clean')&&legacyCircle[l.id]?'ui/'+legacyCircle[l.id]+'.webp':l.asset.slice(0,-4)+'.webp'}:l)};
  const scene=document.createElement('div');scene.className='published-scene';
  const refined=project.layers.some(l=>l.asset==='ui/auto_pill.webp');if(refined)scene.classList.add('atlantis-refined');
  if(project.presentation==='olympus-gold'){
    game.classList.add('olympus-gold');
    // The PWA viewport is taller than the 9:16 authoring canvas. Reuse the
    // published sky source to paint behind system status and home-indicator
    // safe areas without clipping or duplicating the full game interface.
    const sky=project.layers.find(l=>l.id==='sky'&&l.asset&&l.visible!==false);
    if(sky){
      const bleed=document.createElement('img');
      bleed.className='pwa-stage-background';
      bleed.alt='';bleed.draggable=false;bleed.decoding='async';
      bleed.setAttribute('aria-hidden','true');
      bleed.src=asset(sky.asset);
      game.append(bleed);
    }
  }
  const cropImage=(img,c)=>{if(c)Object.assign(img.style,{position:'absolute',left:-c.x/c.w*100+'%',top:-c.y/c.h*100+'%',width:100/c.w+'%',height:100/c.h+'%',objectFit:'fill'});};
  const bindings={winamount:'win',credits:'credits',betlabel:'betText',reels:'reels',spinbutton:'spin',autobtn:'auto',turbobtn:'turbo',menubtn:'menu',soundbtn:'sound',infobtn:'help',minusbtn:'minus',plusbtn:'plus',autolabel:'autoStatus',turbolabel:'turboStatus'};

  // Presentation-only metal shells: derive geometry from the editable control
  // layers. Neither the saved Live release nor local Studio draft is rewritten.
  const shown=id=>project.layers.find(l=>l.id===id&&l.visible!==false&&l.opacity>0);
  const boardArt=shown('controlboard'),creditArt=shown('credits'),betArt=shown('betlabel');
  const minusArt=shown('minusbtn'),plusArt=shown('plusbtn');
  const buyArt=shown('buybtn'),boosterArt=shown('antebtn');
  let splitPanels=null;
  if(project.presentation==='olympus-gold'&&boardArt&&creditArt&&betArt&&minusArt&&plusArt&&buyArt&&boosterArt){
    // Mirror the actual BUY SPIN / Booster panel positions and widths.
    // Use the existing controlboard Y to preserve aligned live value bindings.
    const credit={x:buyArt.x,y:boardArt.y,w:buyArt.w,h:buyArt.h};
    const bet={x:boosterArt.x,y:boardArt.y,w:boosterArt.w,h:buyArt.h};
    const fits=(panel,layer)=>layer.x>=panel.x-1&&layer.x+layer.w<=panel.x+panel.w+1&&
      layer.y>=panel.y-1&&layer.y+layer.h<=panel.y+panel.h+1;
    // Mirror the right (+) inset onto the left (-) inset, regardless of the
    // historical saved minus x. The snapshot and Studio draft are not mutated.
    const mirroredX=bet.x+(bet.x+bet.w-(plusArt.x+plusArt.w));
    // Correct legacy 92px left padding on existing Live snapshots, but
    // respect custom Studio coordinates once the designer moves the button.
    const minusX=Math.abs(minusArt.x-(bet.x+92))<=1?mirroredX:minusArt.x;
    const chipLeft=bet.x+bet.w*.25;
    if(credit.x+credit.w<bet.x&&
       Math.abs(credit.w-bet.w)<12&&
       fits(credit,creditArt)&&fits(bet,betArt)&&
       fits(bet,minusArt)&&fits(bet,plusArt)&&
       minusX>=bet.x&&(refined?minusX+minusArt.w<=betArt.x-8&&betArt.x+betArt.w<=plusArt.x-8:minusX+minusArt.w<=chipLeft-6&&chipLeft+bet.w*.102<betArt.x)){
      splitPanels={credit,bet,skin:buyArt,minusX,z:Math.max(1,Math.min(creditArt.z,betArt.z)-1)};
    }
  }
  const retired=new Set(['winlabel','virtual_note','buytext','freespins_sub','free_arrow','swirl_icon']);
  // Moving a button detaches its captions until the scene is appended. Capture
  // all bindings first so later caption layers retain their live DOM nodes.
  const boundNodes=Object.fromEntries(Object.entries(bindings).map(([id,target])=>[id,document.getElementById(target)]));
  for(const l of project.layers){
    // The functional booster button already renders its own live label.
    // Do not paint legacy "WIN TABLE" over the Booster in published games.
    if(retired.has(l.id)||(l.id==='antetext'&&project.math.reference_rules))continue;
    const wrap=document.createElement('div');wrap.className='published-layer '+l.kind+'-layer';wrap.dataset.layer=l.id;
    Object.assign(wrap.style,{left:l.x/1080*100+'%',top:l.y/1920*100+'%',width:l.w/1080*100+'%',height:l.h/1920*100+'%',zIndex:l.z,opacity:l.opacity/100,transform:`rotate(${l.rotate}deg)`,display:l.visible?'':'none',fontSize:(l.font||40)/1080*100+'cqw',color:l.color||'#ffe5af',...(l.fontFamily?{fontFamily:l.fontFamily}:{})});
    // The 1080x1920 authoring canvas renders into a variable-height PWA.
    // Width (%) and height (%) are no longer physically equal on tall phones.
    // Lock all three circular controls to the GAME WIDTH (cqw) for both axes.
    // The original Studio layer's center remains fixed; labels remain editable.
    const lockedCircle=project.presentation==='olympus-gold'&&
      (l.id==='spinbutton'||(l.kind==='circle'&&
        (l.id==='autobtn'||l.id==='turbobtn')));
    const pillMode=l.kind==='circle'&&['ui/auto_pill.webp','ui/speed_pill.webp'].includes(l.asset);
    if(pillMode)wrap.classList.add('published-mode-pill');
    if(lockedCircle&&!pillMode){
      const diameter=l.w/1080*100;
      const centerY=(l.y+l.h/2)/1920*100;
      wrap.classList.add(l.id==='spinbutton'?'published-spin-circle':'published-mode-circle');
      Object.assign(wrap.style,{
        top:`calc(${centerY}% - ${diameter/2}cqw)`,
        height:diameter+'cqw',
        aspectRatio:'1 / 1'
      });
    }
    if(l.id==='controlboard'&&splitPanels)wrap.style.visibility='hidden';
    if(l.id==='minusbtn'&&splitPanels)wrap.style.left=splitPanels.minusX/1080*100+'%';
    const node=boundNodes[l.id];
    if(node){
      if(l.id==='credits'||l.id==='betlabel'){
        const label=document.createElement('span');
        label.textContent=l.id==='credits'?'Kredit virtual: ':'Nilai taruhan: ';
        if(splitPanels)label.className='sr-only wallet-a11y-label';
        else label.textContent=l.id==='credits'?'CREDIT ': 'BET ';
        wrap.append(label);
      }
      wrap.append(node);
      if(l.id==='spinbutton'){const imgs=node.querySelectorAll('img');for(const [i,img] of Array.from(imgs).entries()){img.src=asset(i===0?l.asset:'ui/spin_rotor.webp');if(i===0)cropImage(img,l.crop);}}
      if(l.kind==='circle'&&l.asset){const bg=document.createElement('img');bg.src=asset(l.asset);bg.alt='';bg.className='control-skin';cropImage(bg,l.crop);node.prepend(bg);node.classList.add('skinned-control');}
      if(l.id==='reels'){wrap.classList.add('live-grid');wrap.append(document.getElementById('bonusRibbon'));}
      if(refined&&l.id==='turbobtn'){
        node.hidden=true;node.classList.add('legacy-speed-control');
        const speeds=document.createElement('div');speeds.className='speed-options';
        speeds.setAttribute('role','group');speeds.setAttribute('aria-label','Kecepatan spin');
        const skin=document.createElement('img');skin.src=asset(l.asset);skin.alt='';skin.className='speed-options-skin';speeds.append(skin);
        for(const mode of ['normal','quick','turbo']){
          const button=document.createElement('button');button.type='button';
          button.dataset.spinSpeed=mode;
          const label=document.createElement('span');label.className='control-label';label.textContent=mode.toUpperCase();button.append(label);
          button.setAttribute('aria-pressed','false');speeds.append(button);
        }
        wrap.append(speeds);
      }
    }else if(l.id==='antebtn'||l.id==='buybtn'){
      const reference=project.math.reference_rules;
      const control=document.getElementById(l.id==='buybtn'?'buyFeature':reference?'anteFeature':'payInfo');control.classList.add('published-feature');if(reference)control.classList.add('live-feature');const bg=document.createElement('img');bg.src=asset(l.asset);bg.alt='';bg.className='feature-skin';cropImage(bg,l.crop);control.prepend(bg);wrap.append(control);
      if(!reference)control.setAttribute('aria-label','Win table · nilai simbol');
    }else if(l.id==='antetext'){
      // The matching functional button supplies its own accessible label.
      wrap.textContent='WIN TABLE';wrap.classList.add('feature-label');
    }else if(l.kind==='image'){
      // The approved logo is a fixed art replacement, not a Studio layout edit.
      // Published snapshots keep all positions, sizes, z-indexes and math.
      const useApprovedLogo=l.id==='logo'&&(l.asset==='custom/atlantis-logo.webp'||l.asset.startsWith('studio:'));
      const image=document.createElement('img');image.src=asset(l.asset);image.alt=l.name;image.draggable=false;
      if(!useApprovedLogo)cropImage(image,l.crop);
      wrap.classList.add('image-crop');
      if(l.id==='logo'){
        wrap.classList.add('brand-logo');
        if(useApprovedLogo){
          // This supplied lockup already contains SKYGATE and crystalline 5000.
          // Never crop it, stretch it, or paint an extra 5000 over the artwork.
          Object.assign(image.style,{position:'static',left:'auto',top:'auto',width:'100%',height:'100%',objectFit:'contain'});
          image.alt='Empire of Atlantis';wrap.classList.add('brand-complete');wrap.append(image);
        }else{
          const mark=document.createElement('span');mark.className='brand-top';mark.append(image);
          image.alt='Skygate';const number=document.createElement('strong');number.className='brand-number';number.textContent='5000';wrap.append(mark,number);
        }
      }else {wrap.append(image);if(window.AtlantisMotion&&l.id==='guardian'&&!l.crop&&l.asset==='custom/atlantis-guardian.webp'&&/^(?:\/play\/)?assets\/custom\/atlantis-guardian\.webp(?:\?.*)?$/.test(image.getAttribute('src')||''))window.AtlantisMotion.mount(wrap,image,asset);}}
    else if(l.kind==='text'||l.kind==='circle')wrap.textContent=l.text;
    if(l.kind==='text'){
      const content=document.createElement('span');content.className='text-content';
      while(wrap.firstChild)content.append(wrap.firstChild);
      wrap.append(content);
    }

    // Underwater atmosphere follows the existing guardian geometry and is never a game control.
    if(l.id==='guardian'&&l.kind==='image'&&l.visible!==false&&l.opacity>0){
      const fx=document.createElement('div');fx.className='atlantis-atmosphere';fx.dataset.fx='underwater-atmosphere';fx.setAttribute('aria-hidden','true');
      Object.assign(fx.style,{left:'0%',top:'0%',width:'100%',height:Math.min(40,(l.y+l.h)/1920*100)+'%',zIndex:Math.max(1,l.z-1),opacity:l.opacity/100});
      const current=document.createElement('span');current.className='atlantis-caustic';fx.append(current);
      for(let i=0;i<12;i++){const p=document.createElement('span');p.className='atlantis-particle';p.style.setProperty('--x',((i*37+7)%100)+'%');p.style.setProperty('--y',((i*23+17)%96)+'%');p.style.setProperty('--s',(1+i%3)+'px');p.style.setProperty('--d',(9+i%6)+'s');p.style.setProperty('--delay',(-i*.73)+'s');fx.append(p);}
      scene.append(fx);
    }
    scene.append(wrap);
  }

  if(splitPanels){
    if(refined)scene.classList.add('has-split-wallet');
    const walletIcons={credit:'symbols/chalice.png',bet:'symbols/orb.png'};
    for(const [name,bounds] of [['credit',splitPanels.credit],['bet',splitPanels.bet]]){
      const shell=document.createElement('div');
      shell.className='split-wallet-panel split-'+name+'-panel';
      shell.dataset.fx='wallet-'+name;
      shell.setAttribute('aria-hidden','true');
      Object.assign(shell.style,{
        left:bounds.x/1080*100+'%',top:bounds.y/1920*100+'%',
        width:bounds.w/1080*100+'%',height:bounds.h/1920*100+'%',
        zIndex:splitPanels.z
      });
      // Identical original frame image AND crop as BUY SPIN. No baked text:
      // CREDIT, BET and +/- remain independent live functional layers.
      const skin=document.createElement('img');
      skin.className='feature-skin wallet-skin';
      skin.alt='';skin.draggable=false;skin.src=asset(splitPanels.skin.asset);
      cropImage(skin,splitPanels.skin.crop);
      shell.append(skin);
      const icon=document.createElement('img');
      icon.className='wallet-coin-icon wallet-coin-'+name;
      icon.setAttribute('aria-hidden','true');
      icon.src=asset(walletIcons[name]);icon.alt='';icon.draggable=false;
      shell.append(icon);
      scene.append(shell);
    }
  }
  const missingBet=['minusbtn','plusbtn'].filter(id=>!project.layers.some(l=>l.id===id));
  if(missingBet.length){const betControls=document.createElement('div');betControls.className='published-bet-controls';for(const id of missingBet)betControls.append(document.getElementById(bindings[id]));document.querySelector('.menu-actions').before(betControls);}
  // Preserve activity details in the menu and a visible virtual-credit identity.
  document.getElementById('status').classList.add('published-status');
  if(!refined){const identity=document.createElement('span');identity.className='published-identity';identity.textContent='VIRTUAL CREDITS\nATLANTIS';scene.append(identity);}
  // The old promo and BET floated against the full viewport while the WIN
  // frame and MENU lived inside the safe-area stage. On iPhones their edges
  // drifted apart. Parent them to the shared, editable Olympus scene instead.
  if(project.presentation==='olympus-gold'){
    const winFrame=shown('winbanner');
    const promo=document.getElementById('promoBadge');
    if(promo&&winFrame){
      // 3.2%-high pill overlaps the frame top by 0.2%, with no visible gap.
      promo.style.top=(winFrame.y/1920*100-3)+'%';
      scene.append(promo);
    }
    const betSettings=document.getElementById('betMenu');
    if(betSettings)scene.append(betSettings);
  }
  game.append(scene);game.classList.add('has-published-scene');
  if(refined)window.AtlantisRefinement?.applyScene(scene,n=>'assets/alpha23/'+n);
  window.SkygateRefitText=()=>window.SkygateTextFit.request(scene);
  window.addEventListener('resize',window.SkygateRefitText);
  window.SkygateRefitText();
};

// Splash and popup identities follow the same published assets and crop as the game.

}
