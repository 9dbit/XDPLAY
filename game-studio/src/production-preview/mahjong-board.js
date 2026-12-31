export function mountBoard(document, window){
const $=id=>document.getElementById(id),Image=window.Image;
const assets='/assets/approved-v082/',tileAssets='/assets/portrait-v085/';
const tileUrl=t=>`${tileAssets}tiles/${t.symbol}-${t.enhanced?'gold':'normal'}.webp`;
const node=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
  const demo=[['M','D','G','O'],['B','L','M','D','E'],['D','W','N','W','E'],['G','E','M','L','O'],['D','G','B','M']].map((c,ci)=>c.map((symbol,r)=>({symbol,enhanced:ci>=1&&ci<=3&&r===2})));
  function tile(data,row){
    const el=node('div',`tile${data.enhanced?' enhanced':''}${data.symbol==='W'?' wild':''}${data.symbol==='S'?' scatter':''}`);
    el.dataset.symbol=data.symbol;el.dataset.row=String(row);el._tile={...data};
    const img=node('img','tile-image');img.src=tileUrl(data);img.alt=data.symbol==='W'?'Wild':data.symbol==='S'?'Scatter':`Tile ${data.symbol}`;img.draggable=false;img.decoding='sync';el.append(img);
    if(!['W','S'].includes(data.symbol)&&tileUrl(data).startsWith(tileAssets)){const glow=node('img','symbol-emission');glow.src=`${assets}symbols/${data.symbol}.webp`;glow.alt='';glow.draggable=false;el.append(glow);}
    return el;
  }
    const cornerVisual=(index,col,edge)=>{
    const offset=edge==='top'?2:3;
    const actual=col[(index+offset)%col.length]||col[0];
    return {symbol:actual.symbol,enhanced:false};
  };
  function reel(col,index){
    const e=node('div',`reel${col.length===4?' short':''}`);
    e.setAttribute('aria-label',`Reel ${index+1}`);
    if(col.length===4){
      for(const edge of ['top','bottom']){
        const art=tileUrl(cornerVisual(index,col,edge));
        e.style.setProperty(`--corner-${edge}-image`,`url("${art}")`);
        e._cornerImages??={};const image=new Image();image.src=art;e._cornerImages[edge]=image;
      }
    }
    col.forEach((t,row)=>e.append(tile(t,row)));
    return e;
  }
  function render(board){
    const root=$('board');
    const same=root.children.length===board.length&&board.every((col,c)=>root.children[c].classList.contains('reel')&&root.children[c].children.length===col.length&&col.every((t,r)=>{const old=root.children[c].children[r]._tile;return old?.symbol===t.symbol&&!!old.enhanced===!!t.enhanced;}));
    if(same){for(const el of root.querySelectorAll('.tile')){el.classList.remove('marked','removed','cracked','wild-pop','morph-charge');el.querySelectorAll('.crack,.win-border').forEach(n=>n.remove());}}
    else root.replaceChildren(...board.map(reel));
    root.setAttribute('aria-label',board.map(c=>c.map(t=>t.symbol).join(' ')).join(' / '));
  }

render(demo);
}
