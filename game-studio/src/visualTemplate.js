import {TEMPLATE,isCreated} from "./projectRegistry.js";
export function makeVisualDraft(p,brand){
 if(!isCreated(p))throw Error("Visual template project required.");
 const layer=(id,name,type,desktop,mobile,props={})=>({id,name,type,x:desktop[0],y:desktop[1],width:desktop[2],height:desktop[3],mobile:{x:mobile[0],y:mobile[1],width:mobile[2],height:mobile[3]},opacity:100,visible:true,locked:false,...props});
 return {gameId:p.id,name:p.name,template:TEMPLATE.id,visualOnly:true,canvas:{device:"mobile",grid:"clean",background:"#23252a",gridSize:24,gridOpacity:28,zoom:75,snap:false},
 layers:[
 layer("background","Background","background",[0,0,960,540],[0,0,390,844],{fill:"#111827",locked:true}),
 layer("heading","Game title","text",[180,25,600,70],[20,24,350,68],{text:p.name,fill:"#f1f5f9"}),
 layer("hero","Artwork placeholder","text",[80,110,800,80],[25,115,340,145],{text:"ARTWORK / BACKGROUND",fill:"#9ca3af"}),
 layer("board","Grid layout placeholder","reels",[180,200,600,195],[20,280,350,290],{fill:"#253449"}),
 layer("controls","UI controls placeholder","text",[180,414,600,55],[20,592,350,110],{text:"CONTROL AREA / VISUAL ONLY",fill:"#b8c4d6"}),
 layer("footer","Footer placeholder","text",[100,484,760,35],[25,740,340,58],{text:"STATIC DESIGN DRAFT",fill:"#9ca3af"})
 ],audio:[{id:"ambience",name:"Ambient audio sample",volume:50,muted:false}],economy:{},brand:{...brand,name:p.name,shortName:p.name.slice(0,24),description:"Static visual design draft.",publicUrl:"",release:"sandbox"}};
}
