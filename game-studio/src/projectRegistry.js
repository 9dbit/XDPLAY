export const PROJECTS=Object.freeze([
 {id:"empire-of-atlantis",name:"Empire of Atlantis",kind:"Visual engine adapter",state:"editable",cover:"/og/empire-of-atlantis.png",layers:22,assets:69},
 {id:"cyber-punk",name:"Cyber Punk",kind:"Local template",state:"template",layers:5},
 {id:"skygate-5000",name:"SKYGATE 5000",kind:"Catalog entry",state:"pending",cover:"/project-covers/skygate-5000.webp"},
 {id:"uno-luck",name:"UNO LUCK",kind:"Catalog entry",state:"pending",cover:"/project-covers/uno-luck.webp"},
 {id:"mahjong-wild",name:"MAHJONG WILD",kind:"Catalog entry",state:"pending",cover:"/project-covers/mahjong-wild.webp"}
].map(Object.freeze));
export const CATALOG_SOURCE="9dbit/XDPLAY main @ 377c63dfc0a4dcb429666f457b55e1e0ac2129f6 / src/data/games.ts";
export const getProject=id=>PROJECTS.find(x=>x.id===id);
export const isEditable=p=>p?.state==="editable"||p?.state==="template";
export function studioRoute(id){return isEditable(getProject(id))?"/?game="+encodeURIComponent(id):"/?view=projects";}
export const projectStorageKey=id=>id==="empire-of-atlantis"?"xdplay-atlantis-studio-alpha03b":id==="cyber-punk"?"softtech-universal-game-studio-v1":null;
export const groupName=(id,isAtlantis)=>{
 if(!isAtlantis)return "Scene";
 if(["sky","guardian","logo"].includes(id))return "Environment & identity";
 if(["reelframe","reels"].includes(id))return "Reel scene";
 if(["winbanner","winamount"].includes(id))return "Result display";
 if(["controlboard","credits","betlabel","minusbtn","plusbtn","buybtn","antebtn"].includes(id))return "Control panels";
 return "Controls & labels";
};
