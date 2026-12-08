export const PROJECTS=Object.freeze([
 {id:"empire-of-atlantis",name:"Empire of Atlantis",kind:"Visual engine adapter",state:"editable",cover:"/og/empire-of-atlantis.png",layers:22,assets:69},
 {id:"cyber-punk",name:"Cyber Punk",kind:"Local template",state:"template",layers:5},
 {id:"skygate-5000",name:"SKYGATE 5000",kind:"Catalog entry",state:"pending",cover:"/project-covers/skygate-5000.webp"},
 {id:"uno-luck",name:"UNO LUCK",kind:"Catalog entry",state:"pending",cover:"/project-covers/uno-luck.webp"},
 {id:"mahjong-wild",name:"MAHJONG WILD",kind:"Catalog entry",state:"pending",cover:"/project-covers/mahjong-wild.webp"},
 {id:"legend-ball-x1000",name:"Legend Ball X1000",kind:"Owner-requested catalog entry",state:"pending"},
 {id:"gachamon",name:"Gachamon",kind:"Owner-requested catalog entry",state:"pending"}
].map(Object.freeze));
export const CATALOG_SOURCE="9dbit/XDPLAY main @ 377c63dfc0a4dcb429666f457b55e1e0ac2129f6 / src/data/games.ts; Legend Ball X1000 and Gachamon added at owner request.";
export const TEMPLATE=Object.freeze({id:"slot-visual",name:"Slot Game",description:"Static visual layout workspace. No betting, RNG, payout, wallet or playable runtime."});
const registryKey="xdplay-studio-created-projects-v1",maxProjects=30;
const defaultStorage=()=>typeof localStorage==="undefined"?null:localStorage;
const validName=n=>typeof n==="string"&&n.trim()===n&&n.length>=2&&n.length<=60&&!/[\u0000-\u001f\u007f]/.test(n);
const validId=id=>typeof id==="string"&&/^draft-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)&&id.length<=72;
export function listCreatedProjects(storage=defaultStorage()){
 try{const rows=JSON.parse(storage?.getItem(registryKey)||"[]"),ids=new Set(),names=new Set(PROJECTS.map(x=>x.name.toLowerCase()));
 if(!Array.isArray(rows))return [];
 return rows.filter(x=>{if(!x||!validId(x.id)||!validName(x.name)||x.template!==TEMPLATE.id||ids.has(x.id)||names.has(x.name.toLowerCase()))return false;ids.add(x.id);names.add(x.name.toLowerCase());return true;}).slice(0,maxProjects).map(x=>({id:x.id,name:x.name,template:TEMPLATE.id,createdAt:typeof x.createdAt==="string"?x.createdAt:"",kind:"Local visual draft",state:"draft",layers:6}));
 }catch{return [];}
}
export const listProjects=(storage=defaultStorage())=>[...PROJECTS,...listCreatedProjects(storage)];
export const getProject=(id,storage=defaultStorage())=>listProjects(storage).find(x=>x.id===id);
export const isEditable=p=>["editable","template","draft"].includes(p?.state);
export const isCreated=p=>p?.state==="draft"&&p.template===TEMPLATE.id;
export function studioRoute(id,storage=defaultStorage()){return isEditable(getProject(id,storage))?"/?game="+encodeURIComponent(id):"/?view=projects";}
export function projectStorageKey(id,storage=defaultStorage()){
 if(id==="empire-of-atlantis")return "xdplay-atlantis-studio-alpha03b";
 if(id==="cyber-punk")return "softtech-universal-game-studio-v1";
 return isCreated(getProject(id,storage))?"xdplay-studio-created-draft-v1:"+id:null;
}
export function createProject(name,template,storage=defaultStorage(),clock=()=>new Date()){
 name=String(name??"").trim();
 if(!validName(name))throw Error("Enter a game name of 2–60 characters.");
 if(template!==TEMPLATE.id)throw Error("Unsupported template.");
 if(!storage)throw Error("Browser storage is unavailable.");
 const created=listCreatedProjects(storage);
 if(created.length>=maxProjects)throw Error("Local project limit reached.");
 if(listProjects(storage).some(p=>p.name.toLowerCase()===name.toLowerCase()))throw Error("A project with this name already exists.");
 const slug=name.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,56).replace(/-$/,"");
 if(!slug)throw Error("Use at least one letter A–Z or digit in the game name.");
 const id="draft-"+slug;
 if(getProject(id,storage))throw Error("This project identifier already exists. Choose another name.");
 const entry={id,name,template:TEMPLATE.id,createdAt:clock().toISOString()};
 storage.setItem(registryKey,JSON.stringify([...created.map(({id,name,template,createdAt})=>({id,name,template,createdAt})),entry]));
 return getProject(id,storage);
}
export const groupName=(id,isAtlantis)=>{
 if(!isAtlantis)return "Scene";
 if(["sky","guardian","logo"].includes(id))return "Environment & identity";
 if(["reelframe","reels"].includes(id))return "Reel scene";
 if(["winbanner","winamount"].includes(id))return "Result display";
 if(["controlboard","credits","betlabel","minusbtn","plusbtn","buybtn","antebtn"].includes(id))return "Control panels";
 return "Controls & labels";
};
